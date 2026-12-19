import { createServer } from "node:http";
import { fixture } from "./fixture.mjs";

const port = Number(process.argv[2] ?? 4177);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("Choose a port from 1024 to 65535.");
const broken = process.argv[3] === "--broken";
const server = createServer((req,res)=>{
  if(req.url!=="/"){res.writeHead(404).end();return}
  res.writeHead(200,{"content-type":"text/html; charset=utf-8"}).end(fixture({broken}));
});
server.listen(port,"127.0.0.1",()=>console.log(`Fixture (${broken?"broken":"working"}): http://127.0.0.1:${port}`));
