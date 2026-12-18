/**
 * Recommended Repo-Scoped Browser Storage Helper (Advisory)
 *
 * Why: Multiple GitHub Pages repos under the same owner share one origin
 * (https://<owner>.github.io). Binding every storage key & save envelope
 * to `<owner>/<repo>` prevents cross-game save collisions.
 */

export async function resolveRepoId(manifestPath = "./game.manifest.json") {
  try {
    const res = await fetch(manifestPath);
    if (res.ok) {
      const m = await res.json();
      if (m && typeof m.id === "string" && m.id.includes("/")) {
        return m.id;
      }
    }
  } catch {
    // Fallback below
  }
  const hostOwner = location.hostname.endsWith(".github.io")
    ? location.hostname.replace(/\.github\.io$/, "")
    : location.hostname || "local";
  const pathRepo = location.pathname.split("/").filter(Boolean)[0] || "dev-game";
  return `${hostOwner}/${pathRepo}`;
}

export class RepoStorage {
  constructor(repoId, schemaVersion = 1) {
    this.repoId = repoId;
    this.schemaVersion = schemaVersion;
    this.prefix = `aigame:${repoId}:`;
  }

  key(slot = "default") {
    return `${this.prefix}${slot}`;
  }

  save(data, slot = "default") {
    const envelope = {
      repoId: this.repoId,
      schemaVersion: this.schemaVersion,
      updatedAt: new Date().toISOString(),
      data,
    };
    localStorage.setItem(this.key(slot), JSON.stringify(envelope));
    return envelope;
  }

  load(slot = "default", migrateFn = null) {
    const raw = localStorage.getItem(this.key(slot));
    if (!raw) return null;
    try {
      const envelope = JSON.parse(raw);
      if (envelope.repoId && envelope.repoId !== this.repoId) {
        return null;
      }
      if (migrateFn && envelope.schemaVersion !== this.schemaVersion) {
        return migrateFn(envelope.data, envelope.schemaVersion);
      }
      return envelope.data;
    } catch {
      return null;
    }
  }

  clear(slot = "default") {
    localStorage.removeItem(this.key(slot));
  }

  exportJSON(data) {
    return JSON.stringify(
      {
        repoId: this.repoId,
        schemaVersion: this.schemaVersion,
        exportedAt: new Date().toISOString(),
        data,
      },
      null,
      2
    );
  }

  parseImportJSON(jsonText, migrateFn = null) {
    const envelope = JSON.parse(jsonText);
    if (!envelope || typeof envelope !== "object" || !("data" in envelope)) {
      throw new Error("存档格式无效：缺少 data 字段");
    }
    if (envelope.repoId && envelope.repoId !== this.repoId) {
      throw new Error(`存档属于其他游戏仓库 (${envelope.repoId})，当前为 ${this.repoId}`);
    }
    if (migrateFn && envelope.schemaVersion !== this.schemaVersion) {
      return migrateFn(envelope.data, envelope.schemaVersion);
    }
    return envelope.data;
  }
}
