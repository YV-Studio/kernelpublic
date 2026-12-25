<?php
declare(strict_types=1);
require __DIR__ . '/inc/bootstrap.php';
destroy_session();
header('Location: /', true, 302);
