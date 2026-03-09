const { spawn } = require('child_process');
const http = require('http');
const net = require('net');

const electronBinary = require('electron');

const viteCommand = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const baseEnv = { ...process.env };
const rendererHost = process.env.ELECTRON_RENDERER_HOST || '127.0.0.1';
const preferredPort = Number(process.env.VITE_DEV_PORT || process.env.ELECTRON_RENDERER_PORT || 5173);

delete baseEnv.ELECTRON_RUN_AS_NODE;

let electronChild = null;
let viteChild = null;

function stopChild(child) {
  if (!child || child.killed) {
    return;
  }
  child.kill('SIGTERM');
}

function waitForDevServer(url, timeoutMs = 30000) {
  const startAt = Date.now();

  return new Promise((resolve, reject) => {
    const probe = () => {
      const req = http.get(url, (res) => {
        res.resume();
        resolve();
      });

      req.setTimeout(1500, () => {
        req.destroy();
      });

      req.on('error', () => {
        if (Date.now() - startAt > timeoutMs) {
          reject(new Error(`Timed out waiting for Vite dev server: ${url}`));
          return;
        }
        setTimeout(probe, 300);
      });
    };

    probe();
  });
}

function isPortAvailable(port, host = rendererHost) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.on('error', () => resolve(false));
    server.listen({ port, host }, () => {
      server.close(() => resolve(true));
    });
  });
}

async function findAvailablePort(startPort, host = rendererHost, attempts = 20) {
  for (let offset = 0; offset < attempts; offset += 1) {
    const port = startPort + offset;
    // eslint-disable-next-line no-await-in-loop
    if (await isPortAvailable(port, host)) {
      return port;
    }
  }
  throw new Error(`Unable to find an available dev server port starting from ${startPort}.`);
}

Promise.resolve()
  .then(async () => {
    const selectedPort = await findAvailablePort(preferredPort);
    const rendererUrl = process.env.ELECTRON_RENDERER_URL || `http://${rendererHost}:${selectedPort}`;
    const viteEnv = {
      ...baseEnv,
      VITE_DEV_PORT: String(selectedPort),
      ELECTRON_RENDERER_URL: rendererUrl,
      ELECTRON_RENDERER_PORT: String(selectedPort),
      ELECTRON_RENDERER_HOST: rendererHost
    };

    viteChild = spawn(viteCommand, ['vite', '--config', 'vite.renderer.config.mjs'], {
      stdio: 'inherit',
      env: viteEnv
    });

    viteChild.on('exit', (code, signal) => {
      if (signal || code === 0) {
        return;
      }
      console.error(`Vite exited unexpectedly (code ${code}).`);
      stopChild(electronChild);
      process.exit(code || 1);
    });

    return { rendererUrl, viteChild, electronEnv: viteEnv };
  })
  .then(async ({ rendererUrl, viteChild, electronEnv }) => {
    await waitForDevServer(rendererUrl);

    electronChild = spawn(electronBinary, ['.'], {
      stdio: 'inherit',
      env: electronEnv
    });

    electronChild.on('exit', (code, signal) => {
      stopChild(viteChild);
      if (signal) {
        process.kill(process.pid, signal);
        return;
      }
      process.exit(code == null ? 1 : code);
    });

    electronChild.on('error', (err) => {
      console.error(err.message);
      stopChild(viteChild);
      process.exit(1);
    });

    return viteChild;
  })
  .catch((err) => {
    console.error(err.message);
    stopChild(viteChild);
    process.exit(1);
  });

['SIGINT', 'SIGTERM'].forEach((signal) => {
  process.on(signal, () => {
    stopChild(electronChild);
    stopChild(viteChild);
    process.exit(0);
  });
});
