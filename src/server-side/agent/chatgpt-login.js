'use strict';

/**
 * Signs in to ChatGPT, for the chat to use the plan of the account, as OpenAI
 * describes for apps that run on the person's computer:
 * https://developers.openai.com/siwc/token-sharing-open-source
 * The sign-in is kept in a file only the person can read.
 */

const { createHash, createPublicKey, randomBytes, randomUUID, verify } = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { userFolder } = require('./library');

const APP_NAME = 'surea11y lab';
const ISSUER = 'https://auth.openai.com';
const PLAN_SCOPE = 'chatgpt.tokens.use.direct';
const SCOPES = `openid profile email offline_access resource.invoke ${PLAN_SCOPE}`;
const RESOURCE = 'https://api.openai.com/v1';
const NEW_CLIENT = 'dynamic_agent_client';
const CALLBACK = '/auth/callback';
const SIGN_IN_MS = 5 * 60_000;
// Renewed this long before it ends, so that it lasts for the request it is used in.
const MARGIN_MS = 5 * 60_000;
const NOT_SIGNED_IN = 'Nobody is signed in to ChatGPT.';
const ENDED = new Set(['invalid_grant', 'invalid_refresh_token', 'token_expired', 'refresh_token_expired', 'refresh_token_invalidated', 'refresh_token_reused']);

const secret = () => randomBytes(32).toString('base64url');
const keptOf = (tokens) => ({ accessToken: tokens.access_token, refreshToken: tokens.refresh_token, expiresAt: Date.now() + (tokens.expires_in ?? 3600) * 1000 });

function partOf(text = '') {
    try { return JSON.parse(Buffer.from(text, 'base64url').toString('utf8')) ?? {}; } catch { return {}; }
}

function createLogin({ file = path.join(userFolder(), 'chatgpt.json'), issuer = ISSUER } = {}) {
    let renewing = null;

    const read = () => {
        try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
    };
    const write = (login) => {
        fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
        const temporary = `${file}.${randomUUID()}.tmp`;
        try {
            fs.writeFileSync(temporary, JSON.stringify(login, null, 2), { mode: 0o600 });
            fs.renameSync(temporary, file);
        } catch (error) {
            fs.rmSync(temporary, { force: true });
            throw error;
        }
    };

    async function askTokens(form) {
        const res = await fetch(`${issuer}/api/accounts/oauth/token`, { method: 'POST', body: new URLSearchParams(form), signal: AbortSignal.timeout(30_000) });
        const body = await res.json().catch(() => ({}));
        if (!res.ok || !body.access_token) {
            const code = String(body.error?.code ?? body.error ?? `HTTP ${res.status}`);
            throw Object.assign(new Error(`ChatGPT did not accept the sign-in (${code})`), { code });
        }
        return body;
    }

    /** Who signed in, once the signature and what it was made for are checked. */
    async function identityOf(token, clientId, nonce) {
        const [head, body, signature] = (token ?? '').split('.');
        const { kid, alg } = partOf(head);
        const claims = partOf(body);
        const { keys = [] } = await (await fetch(`${issuer}/.well-known/jwks.json`, { signal: AbortSignal.timeout(15_000) })).json();
        const key = keys.find((k) => k.kid === kid);
        const signed = key && alg === 'RS256' && verify('RSA-SHA256', Buffer.from(`${head}.${body}`), createPublicKey({ key, format: 'jwk' }), Buffer.from(signature ?? '', 'base64url'));
        if (!signed || claims.iss !== issuer || ![claims.aud].flat().includes(clientId) || claims.nonce !== nonce || !(claims.exp * 1000 > Date.now()) || !claims.sub) {
            throw new Error('The answer from ChatGPT could not be verified. Try again.');
        }
        return { subject: claims.sub, email: claims.email };
    }

    function account() {
        const login = read();
        return login?.refreshToken ? { signedIn: true, email: login.email } : { signedIn: false };
    }

    /** `open` gets the address of the sign-in page. Resolves once the account is signed in. */
    async function signIn(open, signal) {
        // The host id is kept from before the first sign-in: it tells this computer from others with the same account.
        const before = read() ?? { hostId: `urn:uuid:${randomUUID()}` };
        write(before);
        const [state, nonce, verifier] = [secret(), secret(), secret()];
        const listener = await listen(state, AbortSignal.any([AbortSignal.timeout(SIGN_IN_MS), ...(signal ? [signal] : [])]));
        try {
            open(`${issuer}/api/accounts/authorize?${new URLSearchParams({
                ...(before.clientId ? { client_id: before.clientId, ...(before.email ? { login_hint: before.email } : {}) } : { client_id: NEW_CLIENT, agent_name_hint: APP_NAME }),
                ext_agent_host_id: before.hostId, response_type: 'code', redirect_uri: listener.url, scope: SCOPES, resource: RESOURCE, state, nonce,
                code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url'),
            })}`);
            const answer = await listener.answer;
            const error = answer.get('error');
            if (error) throw new Error(error === 'access_denied' ? 'The permission to use your ChatGPT plan was not given.' : `ChatGPT did not sign in: ${answer.get('error_description') ?? error}`);
            const clientId = answer.get('client_id') ?? before.clientId;
            const code = answer.get('code');
            if (!code || !clientId || clientId === NEW_CLIENT) throw new Error('ChatGPT did not finish the sign-in. Try again.');
            if (before.clientId && clientId !== before.clientId) throw new Error('ChatGPT answered for another sign-in. Try again.');
            const tokens = await askTokens({ grant_type: 'authorization_code', client_id: clientId, code, code_verifier: verifier, redirect_uri: listener.url, resource: RESOURCE });
            const { subject, email } = await identityOf(tokens.id_token, clientId, nonce);
            if (before.subject && before.subject !== subject) throw new Error(`That is another account. Sign out of ${before.email ?? 'the current one'} first.`);
            if (!tokens.scope?.split(' ').includes(PLAN_SCOPE) || !tokens.refresh_token) throw new Error('ChatGPT signed in without the permission to use your plan.');
            signal?.throwIfAborted();
            write({ hostId: before.hostId, clientId, subject, email, ...keptOf(tokens) });
        } finally {
            listener.close();
        }
    }

    /** Ends the session at OpenAI and forgets the account here. False when OpenAI could not be told. */
    async function signOut() {
        const login = read();
        if (!login) return true;
        const revoked = !login.refreshToken || await fetch(`${issuer}/api/accounts/oauth/revoke`, {
            method: 'POST', signal: AbortSignal.timeout(15_000),
            body: new URLSearchParams({ token: login.refreshToken, token_type_hint: 'refresh_token', client_id: login.clientId ?? '' }),
        }).then((res) => res.ok, () => false);
        write({ hostId: login.hostId });
        return revoked;
    }

    async function renew() {
        const login = read();
        if (!login?.refreshToken || !login.clientId) throw new Error(NOT_SIGNED_IN);
        let tokens;
        try {
            tokens = await askTokens({ grant_type: 'refresh_token', client_id: login.clientId, refresh_token: login.refreshToken, resource: RESOURCE });
        } catch (error) {
            if (!ENDED.has(error.code)) throw error;
            write({ ...login, accessToken: undefined, refreshToken: undefined, expiresAt: undefined });
            throw new Error('The ChatGPT sign-in has ended. Sign in again from the chat settings.', { cause: error });
        }
        write({ ...login, ...keptOf(tokens), refreshToken: tokens.refresh_token ?? login.refreshToken });
        return tokens.access_token;
    }

    /** A token that can be used now, renewed when it is about to end. */
    async function accessToken() {
        const login = read();
        if (login?.accessToken && (login.expiresAt ?? 0) - Date.now() > MARGIN_MS) return login.accessToken;
        // The token that renews it can be used once, so everyone waits for the same renewal.
        renewing ??= renew().finally(() => { renewing = null; });
        return renewing;
    }

    return { account, signIn, signOut, accessToken };
}

/** Waits on this computer for the browser to come back from the sign-in page. */
async function listen(state, signal) {
    let arrived;
    let failed;
    const answer = new Promise((resolve, reject) => { arrived = resolve; failed = reject; });
    answer.catch(() => {});
    const server = http.createServer((req, res) => {
        const url = new URL(req.url, 'http://127.0.0.1');
        if (req.method !== 'GET' || url.pathname !== CALLBACK || url.searchParams.get('state') !== state) return res.writeHead(404).end();
        const text = url.searchParams.has('error') ? 'You are not signed in' : 'Almost done';
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Referrer-Policy': 'no-referrer' })
            .end(`<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>${text}</title><body style="font: 1.1rem system-ui; margin: 3rem"><h1>${text}</h1><p>Go back to the lab. You can close this tab.</p>`);
        return arrived(url.searchParams);
    });
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    signal.addEventListener('abort', () => failed(new Error('The sign-in was not finished.')), { once: true });
    return {
        url: `http://127.0.0.1:${server.address().port}${CALLBACK}`,
        answer,
        close() { server.close(); setTimeout(() => server.closeAllConnections(), 1000).unref(); },
    };
}

module.exports = { createLogin, NOT_SIGNED_IN };
