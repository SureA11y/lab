'use strict';

/**
 * Offers the chat's tools to an agent over MCP (JSON-RPC on HTTP), on this
 * computer only and with a token, so that no page or other program can call
 * them. A tool is { name, description, input (a JSON Schema), run(input) },
 * run returning text, or { text, images: [{ data, mimeType }] } with base64 data.
 */

const { randomBytes } = require('crypto');
const http = require('http');
const { checkAgainstSchema } = require('../../shared/json-schema-check');

const MAX_BODY_BYTES = 1024 * 1024;

async function startToolServer(tools) {
    const token = randomBytes(24).toString('hex');
    const server = http.createServer((req, res) => {
        handle(req, res, tools, token).catch(() => {
            if (!res.headersSent) res.writeHead(400);
            res.end();
        });
    });
    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
    });
    return {
        url: `http://127.0.0.1:${server.address().port}/mcp`,
        token,
        close() { server.close(); server.closeAllConnections(); },
    };
}

async function handle(req, res, tools, token) {
    if (req.headers.origin || req.headers.authorization !== `Bearer ${token}`) return res.writeHead(403).end();
    if (req.method !== 'POST') return res.writeHead(405, { Allow: 'POST' }).end();
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
        size += chunk.length;
        if (size > MAX_BODY_BYTES) return res.writeHead(413).end();
        chunks.push(chunk);
    }
    const message = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    // Notifications have no id and get no answer.
    if (message.id === undefined) return res.writeHead(202).end();
    const answer = await reply(message, tools);
    return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id: message.id, ...answer }));
}

async function reply({ method, params }, tools) {
    switch (method) {
        case 'initialize':
            return { result: { protocolVersion: params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'surea11y-lab', version: '1' } } };
        case 'ping':
            return { result: {} };
        case 'tools/list':
            return { result: { tools: tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.input })) } };
        case 'tools/call': {
            const tool = tools.find((t) => t.name === params?.name);
            if (!tool) return { error: { code: -32602, message: 'Unknown tool' } };
            try {
                const { text, images } = withImages(await callTool(tool, params.arguments ?? {}));
                return { result: { content: [{ type: 'text', text }, ...images.map((image) => ({ type: 'image', ...image }))] } };
            } catch (error) {
                return { result: { isError: true, content: [{ type: 'text', text: error.message }] } };
            }
        }
        default:
            return { error: { code: -32601, message: 'Method not found' } };
    }
}

const withImages = (output) => (typeof output === 'string' ? { text: output, images: [] } : output);

async function callTool(tool, input) {
    const problems = checkAgainstSchema(tool.input, input);
    if (problems.length) throw new Error(problems.map((p) => `${p.path}: ${p.message}`).join('; '));
    return tool.run(input);
}

module.exports = { startToolServer, callTool, withImages };
