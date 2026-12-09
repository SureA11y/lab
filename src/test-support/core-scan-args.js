'use strict';

// Whether a page.evaluate() call is a scan: the binding sends a scan's
// arguments to the page as one object.
function isCoreScan([, ...args]) {
    const [sent] = args;
    return args.length === 1 && !!sent && typeof sent === 'object' && 'pageUrl' in sent;
}

// A page.evaluate() call's arguments, with a scan's in runa11yCoreInPage's
// order.
function coreScanArgs(call) {
    if (!isCoreScan(call)) return call;
    const [fn, sent] = call;
    return [fn, sent.pageUrl, sent.contextSelector, sent.engineOptions, sent.runOnly];
}

module.exports = { isCoreScan, coreScanArgs };
