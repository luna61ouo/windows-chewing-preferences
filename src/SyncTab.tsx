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
  /** Milliseconds since 1970; 0: never. */
  last_sync: number;
  last_result: string;
  error: string;
  /** The sign-in no longer works; only signing in again helps. */
  signed_out: boolean;
  include_settings: boolean;
  auto_upload: boolean;
  /** Ready to show; empty when everything is on GitHub. */
  not_uploaded: string;
  question: Question | null;
  received: Received[];
};

/** Something the sync does not do without asking. Goes back to the backend as it came. */
type Question =
  | { kind: "deleted_here"; words: string[] }
  | { kind: "deleted_elsewhere"; words: string[]; by: string }
  | { kind: "shortcuts"; texts: string[]; by: string };

/** What one sync brought from other computers. */
type Received = {
  at: number;
  by: string;
  added: string[];
  deleted: string[];
  more: number;
  settings: number;
};

/** One upload on GitHub. */
type Version = { id: string; at: string; what: string };

/** Where setting up has got to. The backend works it out from what GitHub answers. */
type Setup =
  | { step: "login"; code: string }
  | { step: "create" }
  | { step: "allow" }
  | { step: "choose"; saved_at: number; saved_by: string }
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
  asking: {
    flexDirection: "column",
    alignItems: "stretch",
    gap: "8px",
    border: `2px solid ${tokens.colorPaletteMarigoldBorderActive}`,
  },
  list: {
    maxHeight: "120px",
    overflowY: "auto",
    overflowWrap: "anywhere",
    padding: "8px",
    backgroundColor: tokens.colorNeutralBackground3,
    borderRadius: tokens.borderRadiusMedium,
  },
  item: {
    display: "flex",
    alignItems: "center",
    gap: "16px",
    padding: "8px 0",
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
  },
  code: {
    fontFamily: "monospace",
    fontSize: "28px",
    lineHeight: "36px",
    letterSpacing: "4px",
    userSelect: "all",
  },
});

function when(at: number): string {
  const date = new Date(at);
  const time = date.toLocaleTimeString("zh-TW", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const today = date.toDateString() === new Date().toDateString();
  return `${today ? "今天" : date.toLocaleDateString("zh-TW")} ${time}`;
}

const fail = (e: unknown) =>
  message(String(e), { title: "錯誤", kind: "error" });

/** Line breaks and the like would otherwise not be seen. */
const visible = (text: string) =>
  text.replace(/\r?\n/g, "⏎").replace(/[\p{Cc}\p{Cf}]/gu, "�");

/** Chinese words come as `word,bopomofo`. */
const plain = (words: string[]) =>
  words.map((w) => visible(w.split(",")[0])).join("、");

function Asking(props: {
  question: Question;
  busy: boolean;
  onAnswer: (agree: boolean) => void;
}) {
  const styles = useStyles();
  const { question } = props;
  const [title, text, yes, no] = {
    deleted_here: () => [
      `這台一次少了 ${(question as { words: string[] }).words.length} 個字，是你刪的嗎？`,
      "如果不是，可能是檔案壞了或被別的程式動過。回答之前先不同步，其他電腦不受影響。",
      "是我刪的，照著同步",
      "不是，拿回來",
    ],
    deleted_elsewhere: () => [
      `「${(question as { by: string }).by}」刪掉了 ${(question as { words: string[] }).words.length} 個字，這台也要刪嗎？`,
      "回答之前先不同步，這台的字都還在。選留著的話，其他電腦上也會補回來。",
      "這台也刪",
      "不要刪，都留著",
    ],
    shortcuts: () => [
      `「${(question as { by: string }).by}」傳來會自動打字的快捷鍵，要用嗎？`,
      "按下那個鍵，就會替你打出箭頭後面的文字。不是你自己設的就不要用。其他東西照常同步。",
      "是我設的，這台也要用",
      "不要，其他電腦也拿掉",
    ],
  }[question.kind]();
  return (
    <div className={mergeClasses(styles.card, styles.asking)}>
      <Text weight="semibold">{title}</Text>
      <div className={styles.list}>
        {question.kind === "shortcuts"
          ? question.texts.map((t, i) => <div key={i}>{visible(t)}</div>)
          : plain(question.words)}
      </div>
      <Text>{text}</Text>
      <div className={styles.row}>
        <Button disabled={props.busy} onClick={() => props.onAnswer(true)}>
          {yes}
        </Button>
        <Button disabled={props.busy} onClick={() => props.onAnswer(false)}>
          {no}
        </Button>
      </div>
    </div>
  );
}

function ReceivedList(props: { received: Received[] }) {
  const styles = useStyles();
  if (props.received.length === 0) return null;
  return (
    <details>
      <summary>最近從其他電腦收到的</summary>
      {props.received.map((r, i) => (
        <div key={i} className={styles.item}>
          <div className={styles.grow}>
            <Text className={styles.hint}>
              {when(r.at)}，從「{r.by}」
            </Text>
            {r.added.length > 0 && <Text>多了：{plain(r.added)}</Text>}
            {r.deleted.length > 0 && <Text>刪了：{plain(r.deleted)}</Text>}
            {r.more > 0 && <Text>還有 {r.more} 個字沒列出來</Text>}
            {r.settings > 0 && <Text>改了 {r.settings} 項設定</Text>}
          </div>
        </div>
      ))}
    </details>
  );
}

function Versions(props: {
  busy: boolean;
  onRestore: (id: string) => void;
  onBack: () => void;
}) {
  const styles = useStyles();
  const [versions, setVersions] = React.useState<Version[]>();
  React.useEffect(() => {
    invoke("sync_versions")
      .then((v) => setVersions(v as Version[]))
      .catch(async (e) => {
        await fail(e);
        props.onBack();
      });
  }, []);

  const restore = async (v: Version) => {
    const sure = await confirm(
      `設定和字庫都會變回 ${when(Date.parse(v.at))} 那時候的樣子，之後加的字會不見，其他電腦也會跟著變。\n\n還原之後想反悔，可以再回到這裡選還原前的那一次。`,
      { title: "還原", okLabel: "還原", cancelLabel: "取消" },
    );
    if (sure) props.onRestore(v.id);
  };

  return (
    <div className={styles.page}>
      <div className={styles.row}>
        <Button disabled={props.busy} onClick={props.onBack}>
          返回
        </Button>
        <Text weight="semibold">要回到哪一次？</Text>
        {(props.busy || !versions) && <Spinner size="tiny" />}
      </div>
      <div>
        {versions?.map((v, i) => (
          <div key={v.id} className={styles.item}>
            <div className={styles.grow}>
              <Text>{when(Date.parse(v.at))}</Text>
              <Text className={styles.hint}>{visible(v.what)}</Text>
            </div>
            {i === 0 ? (
              <Text className={styles.hint}>現在</Text>
            ) : (
              <Button disabled={props.busy} onClick={() => restore(v)}>
                還原到這次
              </Button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

const STEPS = [
  { step: "login", title: "登入 GitHub" },
  { step: "create", title: "建立存放的地方（只有第一台要做）" },
  { step: "allow", title: "允許露娜輸入法存進去（只有第一台要做）" },
] as const;

function SetupSteps(props: {
  setup: Setup;
  onCreated: () => void;
  onNotCreated: () => void;
  onCancel: () => void;
}) {
  const styles = useStyles();
  const { setup } = props;
  const now = STEPS.findIndex((s) => s.step === setup.step);
  const [opened, setOpened] = React.useState(false);
  const go = () => invoke("sync_open_page", { place: false }).catch(fail);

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
                <Text>按下面的按鈕打開 GitHub，貼上這組代碼、按 Continue，再按綠色的 Authorize：</Text>
                <Text className={styles.code}>{setup.code}</Text>
                <div className={styles.row}>
                  <Button
                    appearance="primary"
                    onClick={async () => {
                      // The code is on the screen as well, should copying fail.
                      await navigator.clipboard
                        .writeText(setup.code)
                        .catch(() => {});
                      go();
                    }}
                  >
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
                  Create repository，看到新的空白專案就是建好了。
                </Text>
                <div className={styles.row}>
                  <Button
                    appearance={opened ? "secondary" : "primary"}
                    onClick={() => {
                      setOpened(true);
                      go();
                    }}
                  >
                    打開 GitHub
                  </Button>
                  <Button
                    appearance={opened ? "primary" : "secondary"}
                    onClick={props.onCreated}
                  >
                    建好了，下一步
                  </Button>
                </div>
              </>
            )}
            {i === now && setup.step === "allow" && (
              <>
                <Text>
                  選 Only select repositories，在下面的清單挑剛剛建立的
                  luna-ime-sync，再按 Install（或 Save）。這樣露娜輸入法只碰得到那一個地方。
                </Text>
                <div className={styles.row}>
                  <Button appearance="primary" onClick={go}>
                    打開 GitHub
                  </Button>
                  <Button
                    onClick={() => {
                      setOpened(false);
                      props.onNotCreated();
                    }}
                  >
                    清單裡沒有？回去建立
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

function SyncTab(props: { onSynced: () => void }) {
  const styles = useStyles();
  const [status, setStatus] = React.useState<SyncStatus>();
  const [setup, setSetup] = React.useState<Setup>();
  const [busy, setBusy] = React.useState(false);
  const [versions, setVersions] = React.useState(false);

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
          props.onSynced();
          return;
        }
        setSetup(next);
        timer = window.setTimeout(ask, 1000);
      } catch (e) {
        if (stopped) return;
        setSetup(undefined);
        reload();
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
    props.onSynced();
    setBusy(false);
  };

  const start = () =>
    invoke("sync_setup_start")
      .then((v) => setSetup(v as Setup))
      .catch(fail);

  const created = () =>
    invoke("sync_setup_created")
      .then((v) => setSetup(v as Setup))
      .catch(fail);

  const notCreated = () =>
    invoke("sync_setup_not_created")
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
    const choose = async (upload: boolean) => {
      setSetup(undefined);
      await run("sync_choose_settings", { upload });
    };
    return (
      <div className={styles.page}>
        <Text size={400} weight="semibold">
          GitHub 上已經有一份設定，跟這台不一樣
        </Text>
        <Text>
          那份是 {when(setup.saved_at)} 從「{setup.saved_by}」存的。第一次要用哪一份？
        </Text>
        <div className={styles.card}>
          <div className={styles.grow}>
            <Text weight="semibold">下載同步</Text>
            <Text className={styles.hint}>這台改成跟 GitHub 上的一樣。</Text>
          </div>
          <Button appearance="primary" onClick={() => choose(false)}>
            用 GitHub 上的
          </Button>
        </div>
        <div className={styles.card}>
          <div className={styles.grow}>
            <Text weight="semibold">上傳覆蓋</Text>
            <Text className={styles.hint}>
              用這台的蓋掉 GitHub 上的，其他電腦也會跟著變。
            </Text>
          </div>
          <Button onClick={() => choose(true)}>用這台的</Button>
        </div>
        <Text className={styles.hint}>
          只問這一次，之後都是自動的。英文字和中文詞不用選：兩邊的會合在一起，不會少。
        </Text>
      </div>
    );
  }

  if (setup && setup.step !== "done")
    return (
      <SetupSteps
        setup={setup}
        onCreated={created}
        onNotCreated={notCreated}
        onCancel={cancel}
      />
    );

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

  if (versions)
    return (
      <Versions
        busy={busy}
        onBack={() => setVersions(false)}
        onRestore={async (id) => {
          await run("sync_restore", { id });
          setVersions(false);
        }}
      />
    );

  const { question } = status;
  const paused = question !== null && question.kind !== "shortcuts";
  return (
    <div className={styles.page}>
      {question && (
        <Asking
          question={question}
          busy={busy}
          onAnswer={(agree) => run("sync_answer", { question, agree })}
        />
      )}
      <div className={styles.card}>
        <div className={styles.grow}>
          <Text weight="semibold">
            {paused ? (
              "先暫停同步"
            ) : status.error ? (
              <span className={styles.error}>沒有同步成功</span>
            ) : (
              <span className={styles.ok}>✓ 同步中</span>
            )}
          </Text>
          {status.error && !paused && <Text>{status.error}</Text>}
          <Text>
            上次同步：
            {status.last_sync
              ? [when(status.last_sync), status.last_result]
                  .filter(Boolean)
                  .join("，")
              : "還沒有"}
          </Text>
          {status.not_uploaded && !status.error && (
            <Text>
              這台有 {status.not_uploaded}還沒上傳，按「立即同步」就會傳上去。
            </Text>
          )}
          <Text className={styles.hint}>
            GitHub：
            <Link
              onClick={() =>
                invoke("sync_open_page", { place: true }).catch(fail)
              }
            >
              {status.place}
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
      <div>
        <Checkbox
          label="自動上傳（不勾：只自動下載，這台改的要按「立即同步」才傳上去）"
          checked={status.auto_upload}
          disabled={busy}
          onChange={(_e, d) => run("sync_auto_upload", { on: d.checked === true })}
        />
        <br />
        <Checkbox
          label="設定也要同步（不勾：只同步英文字和中文詞）"
          checked={status.include_settings}
          disabled={busy}
          onChange={(_e, d) =>
            run("sync_include_settings", { on: d.checked === true })
          }
        />
      </div>
      <ReceivedList received={status.received} />
      <SyncedThings />
      <div className={styles.row}>
        <Button disabled={busy} onClick={() => setVersions(true)}>
          還原到之前...
        </Button>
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
      會同步：設定、英文字、中文詞。存檔時、登入 Windows 時和每小時自動同步，只更新有差的地方。
      <br />
      不會同步：輸入法自己學到的常用詞，還有字體大小。
    </Text>
  );
}

export default SyncTab;
