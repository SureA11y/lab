'use strict';

/** A call to the lab, with the server's words for a problem. A body makes it a POST unless `method` says otherwise. */
export async function callJson(url, body, method = body === undefined ? 'GET' : 'POST') {
    const res = await fetch(url, body === undefined ? {method} : {
        method, headers: {'Content-Type': 'application/json'}, body: typeof body === 'string' ? body : JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(json.error || `The lab answered ${res.status}`), {status: res.status});
    return json;
}
