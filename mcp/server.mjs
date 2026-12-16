#!/usr/bin/env node
import { createInterface } from 'node:readline'
import { parseArgs } from 'node:util'
import { createMcpHandler } from '../shared/mcp.mjs'

function options() {
  const str = { type:'string' }
  const { values } = parseArgs({ options:{
    github:str, branch:str, token:str, 'data-dir':str, 'allow-write':{ type:'boolean' }
  } })
  return {
    repo:values.github ?? process.env.ROASTLOCH_GITHUB_REPO ?? process.env.ROASTLAB_GITHUB_REPO,
    branch:values.branch ?? process.env.ROASTLOCH_GITHUB_BRANCH ?? process.env.ROASTLAB_GITHUB_BRANCH ?? 'main',
    token:values.token ?? process.env.ROASTLOCH_GITHUB_TOKEN ?? process.env.ROASTLAB_GITHUB_TOKEN,
    dataDir:values['data-dir'] ?? process.env.ROASTLOCH_DATA_DIR ?? process.env.ROASTLAB_DATA_DIR,
    allowWrite:values['allow-write'] ?? (process.env.ROASTLOCH_ALLOW_WRITE ?? process.env.ROASTLAB_ALLOW_WRITE) === '1'
  }
}

try {
  const handle = createMcpHandler(options())
  const lines = createInterface({ input:process.stdin, crlfDelay:Infinity, terminal:false })
  for await (const line of lines) {
    let request
    try { request = JSON.parse(line) }
    catch {
      process.stdout.write('{"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Parse error"}}\n')
      continue
    }
    const response = await handle(request)
    if (response) process.stdout.write(JSON.stringify(response) + '\n')
  }
} catch {
  // parseArgs may put a credential in its error message.
  console.error('roastloch-mcp: check stdio and arguments [--github owner/repo] [--branch main] [--token TOKEN] [--data-dir PATH] [--allow-write]')
  process.exitCode = 1
}
