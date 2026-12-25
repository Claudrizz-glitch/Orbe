// O pouco do Node que as rotas esperam encontrar. Precisa ser o primeiro import do motor.
const g = globalThis as unknown as { Buffer?: unknown; process?: unknown };
g.Buffer ??= { byteLength: (s: string) => new TextEncoder().encode(s).length };
g.process ??= { env: { NODE_ENV: 'production' }, cwd: () => '' };
export {};
