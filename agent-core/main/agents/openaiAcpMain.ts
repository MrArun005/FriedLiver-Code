// dist/openai-agent.js: the OpenAI-compatible agent (openaiAcp.ts) on stdin/stdout, configured by its environment.
import { Readable, Writable } from 'node:stream';
import * as acp from '@agentclientprotocol/sdk';
import { openAiAgent, optionsFromEnv } from './openaiAcp';

openAiAgent(optionsFromEnv(process.env)).connect(acp.ndJsonStream(Writable.toWeb(process.stdout) as WritableStream<Uint8Array>, Readable.toWeb(process.stdin) as ReadableStream<Uint8Array>));
