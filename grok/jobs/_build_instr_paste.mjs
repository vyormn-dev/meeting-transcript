import fs from "node:fs";
const text = fs.readFileSync(new URL("./_automation_instructions.txt", import.meta.url), "utf8");
const js = `(() => {
  const el = document.querySelector('.ui-automations-prompt-editor') || document.querySelector('[aria-label="Agent Instructions"]');
  if (!el) return JSON.stringify({err:'no editor', href:location.href, body:document.body.innerText.slice(0,400)});
  el.focus();
  const text = ${JSON.stringify(text)};
  document.execCommand('selectAll', false, null);
  const ok = document.execCommand('insertText', false, text);
  return JSON.stringify({ok, len:(el.innerText||'').length, start:(el.innerText||'').slice(0,80)});
})()`;
fs.writeFileSync(new URL("./_paste_instructions.js", import.meta.url), js);
console.log("ok");
