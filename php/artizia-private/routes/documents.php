<?php
/* PDFs are produced in the browser from /render (same template as before), so there is no PDF route here. */

route('GET', '/documents', function (Request $req) {
    require_auth($req);
    $type = in_array($req->q('type'), ['proforma', 'invoice'], true) ? $req->q('type') : null;
    $from = $req->q('from');
    $to = $req->q('to');
    json_out(list_documents([
        'type' => $type,
        'status' => (string)$req->q('status', ''),
        'q' => $req->q('q'),
        'clientId' => $req->q('client') ? (int)$req->q('client') : null,
        'salespersonId' => $req->q('salesperson') ? (int)$req->q('salesperson') : null,
        'from' => is_string($from) && $from !== '' ? $from : null,
        'to' => is_string($to) && $to !== '' ? $to : null,
        'limit' => $req->q('limit') ? (int)$req->q('limit') : 100,
        'offset' => $req->q('offset') ? (int)$req->q('offset') : 0,
    ]));
});

route('POST', '/documents', function (Request $req) {
    $user = require_auth($req);
    $type = $req->b('type') === 'invoice' ? 'invoice' : 'proforma';
    $id = create_document($type, parse_doc_payload($req->body), $user);
    json_out(load_document($id, $user, $req->origin()), 201);
});

route('GET', '/documents/:id', function (Request $req) {
    $user = require_auth($req);
    json_out(load_document($req->id(), $user, $req->origin()));
});

route('PUT', '/documents/:id', function (Request $req) {
    $user = require_auth($req);
    $id = $req->id();
    update_document($id, parse_doc_payload($req->body), $user);
    json_out(load_document($id, $user, $req->origin()));
});

route('DELETE', '/documents/:id', function (Request $req) {
    $user = require_auth($req);
    delete_document($req->id(), $user);
    json_out(['ok' => true]);
});

route('POST', '/documents/:id/status', function (Request $req) {
    $user = require_auth($req);
    $id = $req->id();
    $status = $req->b('status');
    if (!is_string($status) || $status === '') throw V::fail('status', 'Required');
    $note = $req->b('note');
    set_document_status($id, $status, $user, is_string($note) ? mb_substr($note, 0, 300) : null);
    json_out(load_document($id, $user, $req->origin()));
});

route('POST', '/documents/:id/convert', function (Request $req) {
    $user = require_auth($req);
    $invoiceId = convert_to_invoice($req->id(), $user, $req->b('markApproved') === true);
    json_out(load_document($invoiceId, $user, $req->origin()), 201);
});

route('POST', '/documents/:id/issue', function (Request $req) {
    $user = require_auth($req);
    $id = $req->id();
    $date = is_iso_date($req->b('issueDate')) ? $req->b('issueDate') : null;
    issue_invoice($id, $user, $date);
    json_out(load_document($id, $user, $req->origin()));
});

route('POST', '/documents/:id/duplicate', function (Request $req) {
    $user = require_auth($req);
    $newId = duplicate_document($req->id(), $user);
    json_out(load_document($newId, $user, $req->origin()), 201);
});

route('POST', '/documents/:id/payments', function (Request $req) {
    $user = require_auth($req);
    $id = $req->id();
    add_payment($id, parse_payment($req->body), $user);
    json_out(load_document($id, $user, $req->origin()), 201);
});

route('DELETE', '/documents/:id/payments/:paymentId', function (Request $req) {
    $user = require_auth($req);
    $id = $req->id();
    delete_payment($id, $req->id('paymentId'), $user);
    json_out(load_document($id, $user, $req->origin()));
});

route('POST', '/documents/:id/share', function (Request $req) {
    $user = require_auth($req);
    $id = $req->id();
    $raw = is_array($req->body) && array_key_exists('days', $req->body) ? $req->body['days'] : get_settings()['defaults']['shareLinkDays'];
    $days = ($raw === null || $raw === 0 || !is_numeric($raw)) ? null : ((int)$raw ?: null);
    $link = create_share_link($id, $user, $days);
    $link['url'] = share_url($link['token'], $req->origin());
    json_out($link, 201);
});

route('DELETE', '/documents/:id/share/:linkId', function (Request $req) {
    $user = require_auth($req);
    $id = $req->id();
    revoke_share_link($id, $req->id('linkId'), $user);
    json_out(load_document($id, $user, $req->origin()));
});

route('GET', '/documents/:id/render', function (Request $req) {
    $user = require_auth($req);
    json_out(build_render_model(load_document($req->id(), $user)));
});

/* ---------------- public client view (secure share links) ---------------- */

route('GET', '/public/:token', function (Request $req) {
    $id = document_id_for_token((string)$req->params['token'], true);
    $model = build_render_model(load_document($id));
    if ($model['doc']['type'] === 'invoice' && $model['doc']['status'] === 'draft') throw bad_request('This document is not ready yet');
    header('X-Robots-Tag: noindex');
    json_out($model);
});
