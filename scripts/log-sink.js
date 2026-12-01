// Prints POSTed log lines from the sample page to this terminal. Dev use only; listens on localhost.
const http = require('node:http');

http.createServer((req, res) => {
	res.setHeader('Access-Control-Allow-Origin', '*');
	if (req.method !== 'POST') {
		res.writeHead(204).end();
		return;
	}
	let body = '';
	req.on('data', chunk => { if (body.length < 20000) body += chunk; });
	req.on('end', () => {
		console.log(new Date().toLocaleTimeString(), body);
		res.writeHead(204).end();
	});
}).listen(8081, 'localhost', () => console.log('Log sink listening on http://localhost:8081/log'));
