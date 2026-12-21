import { copyFileSync, mkdirSync } from 'node:fs';
mkdirSync('web/vendor', { recursive: true });
copyFileSync('node_modules/hanzi-writer/dist/hanzi-writer.min.js', 'web/vendor/hanzi-writer.min.js');
copyFileSync('node_modules/bootstrap/dist/css/bootstrap.min.css', 'web/vendor/bootstrap.min.css');
console.log('Copied hanzi-writer.min.js and bootstrap.min.css to web/vendor/');
