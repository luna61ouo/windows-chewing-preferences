// SPDX-License-Identifier: GPL-3.0-or-later

import {
  Button,
  Checkbox,
  Link,
  makeStyles,
  mergeClasses,
  Spinner,
  Text,
  tokens,
} from "@fluentui/react-components";
import { invoke } from "@tauri-apps/api/core";
import { confirm, message } from "@tauri-apps/plugin-dialog";
import React from "react";

/** What the backend knows; the window only shows it. */
export type SyncStatus = {
  /** `null`: not set up on this computer. */
  provider: "github" | null;
  account: string;
  place: string;
  /** Ready to show, e.g. 今天 16:52. Empty: never. */
  last_sync: string;
  last_result: string;
  error: string;
  /** The sign-in no longer works; only signing in again helps. */
  signed_out: boolean;
  include_settings: boolean;
};

/** Where setting up has got to. The backend works it out from what GitHub answers. */
type Setup =
  | { step: "login"; code: string }
  | { step: "create" }
  | { step: "allow" }
  | { step: "choose"; saved_at: string; saved_by: string }
  | { step: "done" };

const useStyles = makeStyles({
  page: { margin: "16px", display: "flex", flexDirection: "column", gap: "16px" },
  card: {
    display: "flex",
    alignItems: "center",
    gap: "16px",
    padding: "16px",
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    borderRadius: tokens.borderRadiusLarge,
  },
  grow: { flex: 1, display: "flex", flexDirection: "column", gap: "4px" },
  hint: { color: tokens.colorNeutralForeground3 },
  error: { color: tokens.colorPaletteRedForeground1 },
  ok: { color: tokens.colorPaletteGreenForeground1 },
  row: { display: "flex", alignItems: "center", gap: "8px" },
  number: {
    width: "28px",
    height: "28px",
    flexShrink: 0,
    alignSelf: "flex-start",
    borderRadius: "50%",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: tokens.colorNeutralBackground4,
    fontWeight: tokens.fontWeightSemibold,
  },
  numberNow: {
    backgroundColor: tokens.colorBrandBackground,
    color: tokens.colorNeutralForegroundOnBrand,
  },
  waiting: { opacity: 0.5 },
  code: {
    fontFamily: "monospace",
    fontSize: "28px",
    lineHeight: "36px",
    letterSpacing: "4px",
    userSelect: "all",
  },
});

const fail = (e: unknown) =>
  message(String(e), { title: "錯誤", kind: "error" });

const STEPS = [
  { step: "login", title: "登入 GitHub" },
  { step: "create", title: "建立存放的地方（只有第一台要做）" },
  { step: "allow", title: "允許露娜輸入法存進去（只有第一台要做）" },
] as const;

function SetupSteps(props: { setup: Setup; onCancel: () => void }) {
  const styles = useStyles();
  const { setup } = props;
  const now = STEPS.findIndex((s) => s.step === setup.step);
  const go = (page: string) => invoke("sync_open_page", { page }).catch(fail);

  return (
    <div className={styles.page}>
      {STEPS.map(({ step, title }, i) => (
        <div
          key={step}
          className={mergeClasses(styles.card, i > now && styles.waiting)}
        >
          <div
            className={mergeClasses(styles.number, i === now && styles.numberNow)}
          >
            {i < now ? "✓" : i + 1}
          </div>
          <div className={styles.grow}>
            <Text weight="semibold">{title}</Text>
            {i === now && setup.step === "login" && (
              <>
                <Text>按下面的按鈕打開 GitHub，貼上這組代碼，再按 Authorize：</Text>
                <Text className={styles.code}>{setup.code}</Text>
                <div className={styles.row}>
                  <Button appearance="primary" onClick={() => go("login")}>
                    複製代碼並打開 GitHub
                  </Button>
                  <Spinner size="tiny" label="等你在網頁上完成" />
                </div>
              </>
            )}
            {i === now && setup.step === "create" && (
              <>
                <Text>
                  網頁上的名字和「Private（私人）」都已經填好，直接按最下面的
                  Create repository。
                </Text>
                <div className={styles.row}>
                  <Button appearance="primary" onClick={() => go("create")}>
                    打開 GitHub
                  </Button>
                  <Spinner size="tiny" label="等你在網頁上完成" />
                </div>
              </>
            )}
            {i === now && setup.step === "allow" && (
              <>
                <Text>
                  選 Only select repositories，挑剛剛建立的 luna-ime-sync，再按
                  Install。這樣露娜輸入法只碰得到那一個地方。
                </Text>
                <div className={styles.row}>
                  <Button appearance="primary" onClick={() => go("allow")}>
                    打開 GitHub
                  </Button>
                  <Spinner size="tiny" label="等你在網頁上完成" />
                </div>
              </>
            )}
          </div>
        </div>
      ))}
      <div>
        <Button onClick={props.onCancel}>取消</Button>
      </div>
    </div>
  );
}

function SyncTab() {
  const styles = useStyles();
  const [status, setStatus] = React.useState<SyncStatus>();
  const [setup, setSetup] = React.useState<Setup>();
  const [busy, setBusy] = React.useState(false);

  const reload = () =>
    invoke("sync_status")
      .then((v) => setStatus(v as SyncStatus))
      .catch(fail);
  React.useEffect(() => {
    reload();
  }, []);

  // While setting up, ask the backend where things stand; it looks at GitHub.
  const waiting = setup !== undefined && setup.step !== "choose";
  React.useEffect(() => {
    if (!waiting) return;
    let stopped = false;
    let timer: number;
    const ask = async () => {
      try {
        const next = (await invoke("sync_setup_check")) as Setup;
        if (stopped) return;
        if (next.step === "done") {
          setSetup(undefined);
          reload();
          return;
        }
        setSetup(next);
        timer = window.setTimeout(ask, 1000);
      } catch (e) {
        if (stopped) return;
        setSetup(undefined);
        fail(e);
      }
    };
    timer = window.setTimeout(ask, 1000);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [waiting]);

  // Runs a command, then shows what it changed.
  const run = async (command: string, args?: Record<string, unknown>) => {
    setBusy(true);
    try {
      await invoke(command, args);
    } catch (e) {
      await fail(e);
    }
    await reload();
    setBusy(false);
  };

  const start = () =>
    invoke("sync_setup_start")
      .then((v) => setSetup(v as Setup))
      .catch(fail);

  const cancel = () => {
    setSetup(undefined);
    invoke("sync_setup_cancel").catch(fail);
  };

  const unbind = async () => {
    const sure = await confirm(
      "這台電腦的設定和字庫都會留著，GitHub 上的也不會刪除，只是不再同步。",
      { title: "解除綁定", okLabel: "解除綁定", cancelLabel: "取消" },
    );
    if (sure) await run("sync_unbind");
  };

  if (!status) return null;

  if (setup?.step === "choose") {
    const choose = async (use: "cloud" | "local") => {
      setSetup(undefined);
      await run("sync_choose_settings", { use });
    };
    return (
      <div className={styles.page}>
        <Text size={400} weight="semibold">
          GitHub 上已經有一份設定
        </Text>
        <Text>
          是 {setup.saved_at} 從「{setup.saved_by}」存的，跟這台不一樣。設定要用哪一份？
        </Text>
        <div className={styles.row}>
          <Button appearance="primary" onClick={() => choose("cloud")}>
            用 GitHub 上的
          </Button>
          <Button onClick={() => choose("local")}>用這台的</Button>
        </div>
        <Text className={styles.hint}>
          英文字和中文詞不用選：兩邊的會合在一起，不會少。
        </Text>
      </div>
    );
  }

  if (setup && setup.step !== "done")
    return <SetupSteps setup={setup} onCancel={cancel} />;

  if (!status.provider)
    return (
      <div className={styles.page}>
        <Text>在每台電腦綁定同一個帳號，設定和字庫就會自動保持一樣。</Text>
        <div className={styles.card}>
          <div className={styles.grow}>
            <Text weight="semibold">GitHub</Text>
            <Text className={styles.hint}>
              存在你自己帳號的私人專案裡，別人看不到。
            </Text>
          </div>
          <Button appearance="primary" onClick={start}>
            綁定
          </Button>
        </div>
        <SyncedThings />
      </div>
    );

  return (
    <div className={styles.page}>
      <div className={styles.card}>
        <div className={styles.grow}>
          <Text weight="semibold">
            {status.error ? (
              <span className={styles.error}>沒有同步成功</span>
            ) : (
              <span className={styles.ok}>✓ 同步中</span>
            )}
          </Text>
          {status.error && <Text>{status.error}</Text>}
          <Text>
            上次同步：{status.last_sync || "還沒有"}
            {status.last_result && `，${status.last_result}`}
          </Text>
          <Text className={styles.hint}>
            GitHub：
            <Link
              onClick={() =>
                invoke("sync_open_page", { page: "place" }).catch(fail)
              }
            >
              {status.account}/{status.place}
            </Link>
          </Text>
        </div>
        {status.signed_out ? (
          <Button appearance="primary" onClick={start}>
            重新登入
          </Button>
        ) : (
          <Button
            appearance="primary"
            disabled={busy}
            onClick={() => run("sync_now")}
          >
            {busy ? "同步中…" : "立即同步"}
          </Button>
        )}
      </div>
      <Checkbox
        label="設定也要同步（不勾就只同步字庫）"
        checked={status.include_settings}
        disabled={busy}
        onChange={(_e, d) =>
          run("sync_include_settings", { include: d.checked === true })
        }
      />
      <SyncedThings />
      <div>
        <Button disabled={busy} onClick={unbind}>
          解除綁定
        </Button>
      </div>
    </div>
  );
}

function SyncedThings() {
  const styles = useStyles();
  return (
    <Text className={styles.hint}>
      會同步：設定、英文字、中文詞。存檔時、開機後和每小時各同步一次。
      <br />
      不會同步：輸入法自己學到的常用詞，還有字體大小。
    </Text>
  );
}

export default SyncTab;
