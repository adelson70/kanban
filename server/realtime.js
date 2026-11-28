// Tempo real (SSE): cada alteração feita pela API (app ou MCP) vira um evento para os navegadores conectados.
// Um processo só, então basta memória. Os últimos eventos ficam guardados para a retomada via Last-Event-ID.
import { HttpError, str } from './http.js';

export function createRealtime({ bufferSize = 500, maxClients = 50, heartbeatMs = 25_000 } = {}) {
  const BOOT = Date.now().toString(36); // muda a cada reinício: ids de antes do reinício pedem recarga completa
  const live = { seq: 0, buffer: [], clients: new Set() };
  const frame = (e) => `id: ${BOOT}-${e.seq}\nevent: ${e.type}\ndata: ${e.data}\n\n`;
  setInterval(() => { for (const res of live.clients) res.write(': ping\n\n'); }, heartbeatMs).unref();

  // origin: id da aba que fez a alteração (header X-Client-Id), para ela ignorar o próprio eco
  function emit(req, type, projectId, payload = {}) {
    const e = { seq: ++live.seq, type, data: JSON.stringify({ ...payload, project_id: projectId, origin: str(req.get('x-client-id'), 64) || '' }) };
    live.buffer.push(e);
    if (live.buffer.length > bufferSize) live.buffer.shift();
    const f = frame(e);
    for (const res of live.clients) res.write(f);
  }

  // GET /api/events. O navegador lê com fetch (manda o Bearer); o stream fecha quando o token expira
  // e o cliente reconecta com o token renovado, retomando do último id recebido.
  function stream(req, res) {
    if (live.clients.size >= maxClients) throw new HttpError(503, 'conexões de tempo real demais');
    res.set({ 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
    res.flushHeaders();
    res.write('retry: 3000\n\n');
    const last = /^([a-z0-9]+)-(\d+)$/.exec(req.get('last-event-id') || '');
    const now = `id: ${BOOT}-${live.seq}\n`;
    if (!last) res.write(`${now}event: hello\ndata: {}\n\n`);
    else {
      const since = Number(last[2]);
      const oldest = live.buffer[0]?.seq ?? live.seq + 1;
      if (last[1] !== BOOT || since > live.seq || since < oldest - 1) res.write(`${now}event: resync\ndata: {}\n\n`);
      else for (const e of live.buffer) if (e.seq > since) res.write(frame(e));
    }
    live.clients.add(res);
    const ttl = req.user.exp ? req.user.exp * 1000 - Date.now() : null; // token do MCP não expira
    const timer = ttl == null ? null : setTimeout(() => res.end(), Math.max(0, ttl));
    req.on('close', () => { live.clients.delete(res); clearTimeout(timer); });
  }

  // Desligamento: streams abertos impediriam o server.close
  const closeAll = () => { for (const res of live.clients) res.end(); };

  return { emit, stream, closeAll };
}
