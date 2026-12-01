import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';

/**
 * Guards for the deployment files: the box's one compose file, its .env
 * example, the GitHub workflows and Dependabot. These are not run by the app,
 * so nothing else would notice a regression until a box or a workflow broke.
 */
const root = join(import.meta.dirname, '..', '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const yamlOf = (p: string) => parse(read(p));

const compose = yamlOf('deploy/compose.yml');
const envExample = read('deploy/.env.example');
const workflowFiles = readdirSync(join(root, '.github/workflows')).filter((f) => /\.ya?ml$/.test(f));

describe('deploy/compose.yml (the box file)', () => {
  it('runs a pulled image and never builds', () => {
    for (const [name, svc] of Object.entries<Record<string, unknown>>(compose.services)) {
      expect(svc.image, `${name} has an image`).toBeTruthy();
      expect(svc.build, `${name} must not build on the box`).toBeUndefined();
    }
  });

  it('pins no static IP anywhere (the 2026-11-12 outage)', () => {
    expect(read('deploy/compose.yml')).not.toMatch(/ipv4_address|ipv6_address/);
    for (const f of readdirSync(root).filter((f) => /compose.*\.ya?ml$/.test(f))) {
      expect(read(f), f).not.toMatch(/ipv4_address|ipv6_address/);
    }
  });

  it('publishes no host port from the app; only the opt-in publish profile has ports', () => {
    expect(compose.services.shiplog.ports).toBeUndefined();
    expect(compose.services.publish.profiles).toEqual(['publish']);
  });

  it('reaches the app by name on the tunnel network', () => {
    expect(compose.services.shiplog.networks.edge.aliases).toContain('shiplog');
    expect(compose.services.shiplog.container_name).toMatch(/SHIPLOG_CONTAINER_NAME/);
  });

  it('keeps the old volume names so a box carries its volumes over', () => {
    expect(Object.keys(compose.volumes).sort()).toEqual(['shiplog-data', 'shiplog-users']);
  });

  it('passes TRUST_PROXY through from .env', () => {
    expect(compose.services.shiplog.environment.TRUST_PROXY).toMatch(/\$\{TRUST_PROXY/);
  });

  it('documents every variable it reads in .env.example', () => {
    const text = read('deploy/compose.yml');
    const interpolated = [...text.matchAll(/\$\{([A-Z_]+)/g)].map((m) => m[1]);
    // Value-less entries (`NAME:` with nothing after) pass a var only when set.
    const passThrough = [...text.matchAll(/^ {6}([A-Z_]+):\s*$/gm)].map((m) => m[1]);
    for (const v of new Set([...interpolated, ...passThrough])) {
      expect(envExample, `${v} documented`).toMatch(new RegExp(`^#?${v}=`, 'm'));
    }
  });

  it('never passes an inline secret as an empty string', () => {
    const env = compose.services.shiplog.environment;
    for (const k of ['SESSION_SECRET', 'OWNER_PASSWORD', 'DATA_REPO_TOKEN', 'ASSISTANT_API_KEY']) {
      expect(env[k], `${k} is value-less`).toBeNull();
      expect(envExample, `${k} is commented out`).toMatch(new RegExp(`^#${k}=$`, 'm'));
    }
  });

  it('carries no secret value in .env.example', () => {
    for (const line of envExample.split('\n').filter((l) => /^[A-Z_]+=/.test(l))) {
      const eq = line.indexOf('=');
      const key = line.slice(0, eq);
      const value = line.slice(eq + 1);
      if (/(SECRET|PASSWORD|TOKEN|API_KEY)$/.test(key)) {
        expect(value, `${key} must be blank in the example`).toBe('');
      }
    }
  });
});

describe('the old build-on-the-box files are gone', () => {
  it('has no root compose file that builds', () => {
    for (const f of ['docker-compose.yml', 'docker-compose.vps.yml', 'docker-compose.demo.yml']) {
      expect(existsSync(join(root, f)), `${f} removed`).toBe(false);
    }
  });
});

describe('GitHub workflows', () => {
  it('pins every third-party action to a full commit SHA', () => {
    for (const f of workflowFiles) {
      const text = read(`.github/workflows/${f}`);
      for (const m of text.matchAll(/uses:\s*([^\s#]+)/g)) {
        expect(m[1], `${f}: ${m[1]}`).toMatch(/^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/);
      }
    }
  });

  it('ci runs the check command on pull requests and main', () => {
    const ci = yamlOf('.github/workflows/ci.yml');
    expect(ci.on).toHaveProperty('pull_request');
    expect(ci.on.push.branches).toEqual(['main']);
    expect(ci.permissions).toEqual({ contents: 'read' });
    const runs = ci.jobs.check.steps.map((s: { run?: string }) => s.run).filter(Boolean);
    expect(runs).toContain('npm run check');
  });

  it('image publishes on main and v* tags, builds only on pull requests, least privilege', () => {
    const wf = yamlOf('.github/workflows/image.yml');
    expect(wf.on.push.branches).toEqual(['main']);
    expect(wf.on.push.tags).toEqual(['v*']);
    expect(wf.on).toHaveProperty('pull_request');
    expect(wf.permissions).toEqual({ contents: 'read', packages: 'write' });
    expect(wf.jobs.image.env.PUSH).toBe("${{ github.event_name != 'pull_request' }}");
    const build = wf.jobs.image.steps.find((s: { uses?: string }) => s.uses?.startsWith('docker/build-push-action'));
    expect(build.with.push).toBe("${{ env.PUSH == 'true' }}");
    // No long-lived registry secret: only the workflow's own GITHUB_TOKEN.
    const secrets = [...read('.github/workflows/image.yml').matchAll(/secrets\.([A-Z_]+)/g)].map((m) => m[1]);
    expect(new Set(secrets)).toEqual(new Set(['GITHUB_TOKEN']));
  });
});

describe('Dependabot', () => {
  it('covers actions and docker monthly, grouped; npm security-only', () => {
    const d = yamlOf('.github/dependabot.yml');
    const by = Object.fromEntries(d.updates.map((u: { 'package-ecosystem': string }) => [u['package-ecosystem'], u]));
    for (const eco of ['github-actions', 'docker']) {
      expect(by[eco].schedule.interval).toBe('monthly');
      expect(Object.keys(by[eco].groups).length).toBeGreaterThan(0);
    }
    expect(by.npm['open-pull-requests-limit']).toBe(0);
  });
});
