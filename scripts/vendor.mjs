import { copyFileSync, mkdirSync } from 'node:fs';
mkdirSync('web/vendor', { recursive: true });
copyFileSync('node_modules/hanzi-writer/dist/hanzi-writer.min.js', 'web/vendor/hanzi-writer.min.js');
copyFileSync('node_modules/bootstrap/dist/css/bootstrap.min.css', 'web/vendor/bootstrap.min.css');
copyFileSync('node_modules/bootstrap/dist/js/bootstrap.bundle.min.js', 'web/vendor/bootstrap.bundle.min.js');
console.log('Copied hanzi-writer.min.js, bootstrap.min.css, and bootstrap.bundle.min.js to web/vendor/');
