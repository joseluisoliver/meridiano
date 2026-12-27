<?php

return [
    // Serialize requests that share a session so a late response cannot restore a signed-out session.
    'block' => true,
    'block_lock_seconds' => 45,
    'block_wait_seconds' => 10,
];
