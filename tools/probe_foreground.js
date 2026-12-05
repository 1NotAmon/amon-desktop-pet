'use strict';
// Diagnostic: print the current foreground window geometry / class / exe.
const path = require('path');
const winapi = require(path.join(__dirname, '..', 'src', 'winapi'));

console.log('native available:', winapi.available, winapi.failure || '');
const fg = winapi.foreground();
console.log(JSON.stringify(fg, null, 2));
