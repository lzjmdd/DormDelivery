const fs = require('fs');
const path = require('path');

const output = path.resolve(__dirname, '..', 'dist', 'build', 'mp-weixin');
fs.rmSync(output, { recursive: true, force: true });
console.log('cleaned mp-weixin build output');
