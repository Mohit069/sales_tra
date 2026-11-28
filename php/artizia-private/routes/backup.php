<?php

route('GET', '/backup/database', function (Request $req) {
    require_admin($req);
    $tmp = backups_dir() . '/download-' . (int)(microtime(true) * 1000) . '.db';
    db_snapshot($tmp);
    send_file_download($tmp, 'artizia-database-' . today_iso() . '.db', 'application/x-sqlite3');
    @unlink($tmp);
});

route('GET', '/backup/full', function (Request $req) {
    require_admin($req);
    $zip = full_backup_zip();
    send_file_download($zip, 'artizia-full-backup-' . today_iso() . '.zip', 'application/zip');
    @unlink($zip);
});

route('GET', '/backup/list', function (Request $req) {
    require_admin($req);
    json_out(array_map(fn ($n) => ['name' => $n, 'size' => filesize(backups_dir() . "/$n")], auto_backup_names()));
});

route('GET', '/backup/auto/:name', function (Request $req) {
    require_admin($req);
    $name = (string)$req->params['name'];
    if (!preg_match('/^auto-\d{4}-\d{2}-\d{2}\.db$/', $name) || !is_file(backups_dir() . "/$name")) throw not_found('Backup not found');
    send_file_download(backups_dir() . "/$name", "artizia-$name", 'application/x-sqlite3');
});

route('GET', '/export/:entity', function (Request $req) {
    require_admin($req);
    $entity = preg_replace('/\.csv$/', '', (string)$req->params['entity']);
    $rows = export_rows($entity);
    if ($rows === null) throw not_found('Unknown export');
    send_csv("artizia-$entity-" . today_iso() . '.csv', $rows);
});
