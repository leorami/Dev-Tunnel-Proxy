'use strict';
/**
 * Fixed private Ollama completion. No caller-supplied URL, model, tools, or remote fallback.
 * 127.0.0.1 is the host loopback. host.docker.internal is the existing container-to-host path.
 */
const http = require('node:http');

const ENDPOINTS = Object.freeze([
  Object.freeze({hostname: '127.0.0.1', port: 11434}),
  Object.freeze({hostname: 'host.docker.internal', port: 11434}),
]);
const MODEL = 'qwen3:4b-instruct-2507-q4_K_M';
const CHAT_PATH = '/api/chat';
// A timeout is not proof that nothing was submitted. Only these codes can fail
// over, and only when the socket never connected and no body bytes were written.
const CONNECT_FAILURES = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EHOSTUNREACH', 'EAI_AGAIN']);

function extractJsonObject(text){
  const trimmed = String(text || '').trim();
  let candidate = trimmed;
  if (!(trimmed.startsWith('{') && trimmed.endsWith('}'))){
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start >= 0 && end > start) candidate = trimmed.slice(start, end + 1);
  }
  try {
    const value = JSON.parse(candidate);
    // Preserve invalid fields for the strict downstream validator.
    return JSON.stringify(value);
  } catch {
    return candidate;
  }
}

function aborted(){
  return Object.assign(new Error('LOCAL_MODEL_ABORTED'), {code: 'ABORT_ERR', submitted: true});
}

function postChat(request, endpoint, messages, bounds){
  const signal = bounds && bounds.signal;
  const timeoutMs = bounds && Number.isFinite(bounds.timeoutMs) ? bounds.timeoutMs : 20000;
  if (signal && signal.aborted) return Promise.reject(aborted());
  if (!(timeoutMs > 0)) return Promise.reject(aborted());
  const body = Buffer.from(JSON.stringify({
    model: MODEL,
    messages,
    stream: false,
    format: 'json',
    think: false,
    options: {temperature: 0.3, num_predict: 360},
  }));
  if (body.length > 16000) return Promise.reject(new Error('LOCAL_PROMPT_TOO_LARGE'));
  return new Promise((resolve, reject) => {
    let settled = false;
    let submitted = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      if (signal) signal.removeEventListener('abort', onAbort);
      if (error){
        if (submitted) error.submitted = true;
        reject(error);
      } else resolve(value);
    };
    const req = request({
      protocol: 'http:',
      hostname: endpoint.hostname,
      port: endpoint.port,
      path: CHAT_PATH,
      method: 'POST',
      headers: {'content-type': 'application/json', 'content-length': body.length},
      timeout: timeoutMs,
    }, (res) => {
      submitted = true;
      const chunks = [];
      let size = 0;
      res.on('data', (chunk) => {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        size += buf.length;
        if (size > 32768){
          req.destroy();
          finish(new Error('LOCAL_MODEL_RESPONSE_TOO_LARGE'));
          return;
        }
        chunks.push(buf);
      });
      res.on('end', () => {
        if (res.statusCode !== 200) return finish(Object.assign(new Error('LOCAL_MODEL_HTTP'), {code: 'HTTP'}));
        let parsed;
        try { parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
        catch { return finish(new Error('LOCAL_MODEL_BAD_ENVELOPE')); }
        const content = parsed && parsed.message && parsed.message.content;
        if (typeof content !== 'string' || !content.trim()) return finish(new Error('LOCAL_MODEL_EMPTY'));
        finish(null, extractJsonObject(content));
      });
    });
    const onAbort = () => {
      req.destroy();
      finish(aborted());
    };
    if (signal) signal.addEventListener('abort', onAbort);
    req.on('socket', (socket) => {
      const mark = () => {
        if (socket && socket.bytesWritten > 0) submitted = true;
      };
      mark();
      if (socket && typeof socket.on === 'function') socket.on('connect', mark);
    });
    req.on('timeout', () => {
      submitted = true;
      req.destroy();
      finish(Object.assign(new Error('LOCAL_MODEL_TIMEOUT'), {code: 'ETIMEDOUT'}));
    });
    req.on('error', (error) => finish(error));
    req.end(body);
  });
}

function beforeSubmit(error){
  return !!(error && error.submitted !== true && CONNECT_FAILURES.has(error.code));
}

function createLocalOllamaComplete({requestImpl} = {}){
  const request = requestImpl || http.request;
  return async function complete(input){
    if (!input || !Array.isArray(input.messages) || input.messages.length !== 2){
      throw new Error('INVALID_LOCAL_MESSAGES');
    }
    const signal = input.signal;
    let timeoutMs = 20000;
    if (Number.isFinite(input.deadlineAt)) timeoutMs = Math.min(20000, input.deadlineAt - Date.now());
    let lastError = new Error('LOCAL_MODEL_UNREACHABLE');
    for (const endpoint of ENDPOINTS){
      if (signal && signal.aborted) throw aborted();
      if (!(timeoutMs > 0)) throw aborted();
      try {
        return await postChat(request, endpoint, input.messages, {signal, timeoutMs});
      } catch (error){
        lastError = error;
        if (Number.isFinite(input.deadlineAt)) timeoutMs = Math.min(20000, input.deadlineAt - Date.now());
        if (beforeSubmit(error)) continue;
        throw error;
      }
    }
    throw lastError;
  };
}

module.exports = Object.freeze({
  ENDPOINTS,
  MODEL,
  createLocalOllamaComplete,
});
