// SPDX-License-Identifier: GPL-3.0-or-later

import { Button, Field, Text, Textarea, tokens } from "@fluentui/react-components";
import { invoke } from "@tauri-apps/api/core";
import { message, open, save } from "@tauri-apps/plugin-dialog";
import React from "react";

// Same rule as is_usable() in chewing_tip_core/src/english_words.rs.
const USABLE = /^[A-Za-z0-9.,/;-]{1,64}$/;

const split = (text: string) =>
  text
    .split(/\r?\n/)
    .map((w) => w.trim())
    .filter((w) => w !== "");

// only the ones that work
const count = (text: string) =>
  new Set(
    split(text)
      .filter((w) => USABLE.test(w))
      .map((w) => w.toLowerCase()),
  ).size;

const fileFilters = [{ name: "英文字庫", extensions: ["txt"] }];

const EnglishWordsTab = ({ styles, words, setWords, mixedInput }) => {
  const [status, setStatus] = React.useState<string>("");
  const unusable = split(words).filter((w) => !USABLE.test(w));

  const showError = (e: unknown) =>
    message(String(e), { title: "錯誤", kind: "error" });

  const importWords = async () => {
    const path = await open({ multiple: false, filters: fileFilters });
    if (!path) {
      return;
    }
    try {
      const incoming = await invoke("read_english_words", { path });
      const merged = (await invoke("merge_english_words", {
        current: words,
        incoming,
      })) as string;
      setStatus(
        `加入 ${count(merged) - count(words)} 個新的字，原有的都還在。按「套用」或「確定」才會存起來。`,
      );
      setWords(merged);
    } catch (e) {
      await showError(e);
    }
  };

  const exportWords = async () => {
    const path = await save({
      defaultPath: "露娜輸入法英文字庫.txt",
      filters: fileFilters,
    });
    if (!path) {
      return;
    }
    try {
      await invoke("export_english_words", { path, text: words });
      setStatus(`已匯出 ${count(words)} 個字。`);
    } catch (e) {
      await showError(e);
    }
  };

  return (
    <div className={styles.content} role="tabpanel" aria-labelledby="EnglishWords">
      <div className={styles.column}>
        <Field label="常用的英文字，一行一個。打完按空白，就會照這裡的寫法留下來：">
          <Textarea
            value={words}
            placeholder={"例如：\nFORMOVA\nLM3886"}
            style={{ height: "42vh" }}
            textarea={{ className: styles.texarea_inner, spellCheck: false }}
            onChange={(_ev, data) => {
              setStatus("");
              setWords(data.value);
            }}
          />
        </Field>
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <Button onClick={importWords}>匯入...</Button>
          <Button onClick={exportWords} disabled={split(words).length === 0}>
            匯出...
          </Button>
          <Text>{status || `共 ${count(words)} 個字`}</Text>
        </div>
        {unusable.length > 0 && (
          <Text style={{ color: tokens.colorPaletteRedForeground1, marginTop: "8px" }}>
            這幾行不會生效（只能用英文字母、數字和 - . , / ;，中間不能有空格）：
            {unusable.slice(0, 5).join("、")}
            {unusable.length > 5 && `……共 ${unusable.length} 行`}
          </Text>
        )}
        {!mixedInput && (
          <Text style={{ color: tokens.colorPaletteRedForeground1, marginTop: "8px" }}>
            目前「中英混打」是關的，字庫要打開它才有作用。
          </Text>
        )}
        <Text style={{ marginTop: "12px" }}>
          ・打小寫就好，會自動換成這裡的大小寫：formova → FORMOVA
          <br />
          ・後面直接接中文也不會不見：formovacl3 → FORMOVA好
          <br />
          ・有 3 4 6 7 的字（例如 LM3886）打到一半可能先變成中文，按空白就會換回來
          <br />
          ・字庫比注音優先：放了 up，打 up 按空白就不會出「因」
          <br />
          ・匯入只會加新的字，不會刪掉原有的
        </Text>
      </div>
    </div>
  );
};

export default EnglishWordsTab;
