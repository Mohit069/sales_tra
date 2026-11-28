<?php
/* Artizia Sales Studio — API front controller. All /api/* requests arrive here (see public_html/.htaccess). */
require dirname(__DIR__) . '/artizia-private/bootstrap.php';
app_handle();
