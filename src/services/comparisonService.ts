import { escapeHTML } from "./securityService";

export interface DiffLine {
  type: "same" | "add" | "del";
  leftNum?: number;
  rightNum?: number;
  text: string;
}

export function computeLineDiff(leftText: string, rightText: string, maxLines = 1500): DiffLine[] {
  const a = leftText.split(/\r?\n/).slice(0, maxLines);
  const b = rightText.split(/\r?\n/).slice(0, maxLines);
  const m = a.length;
  const n = b.length;

  // For very large files, fall back to direct line-by-line comparison to avoid O(mn) memory spike
  if (m * n > 400_000) {
    const out: DiffLine[] = [];
    const max = Math.max(m, n);
    for (let i = 0; i < max; i++) {
      if (i < m && i < n && a[i] === b[i]) {
        out.push({ type: "same", leftNum: i + 1, rightNum: i + 1, text: a[i] });
      } else {
        if (i < m) out.push({ type: "del", leftNum: i + 1, text: a[i] });
        if (i < n) out.push({ type: "add", rightNum: i + 1, text: b[i] });
      }
    }
    return out;
  }

  const dp: Uint32Array[] = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      out.push({ type: "same", leftNum: i + 1, rightNum: j + 1, text: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ type: "del", leftNum: i + 1, text: a[i] });
      i++;
    } else {
      out.push({ type: "add", rightNum: j + 1, text: b[j] });
      j++;
    }
  }
  while (i < m) {
    out.push({ type: "del", leftNum: i + 1, text: a[i++] });
  }
  while (j < n) {
    out.push({ type: "add", rightNum: j + 1, text: b[j++] });
  }
  return out;
}

export function renderDiffView(container: HTMLElement, leftName: string, rightName: string, lines: DiffLine[]): void {
  const adds = lines.filter((l) => l.type === "add").length;
  const dels = lines.filter((l) => l.type === "del").length;

  const htmlRows = lines
    .map((l) => {
      const marker = l.type === "add" ? "+" : l.type === "del" ? "-" : " ";
      const cls = l.type === "add" ? "diff-add" : l.type === "del" ? "diff-del" : "diff-same";
      return `<div class="diff-row ${cls}"><span class="diff-ln">${l.leftNum ?? ""}</span><span class="diff-ln">${l.rightNum ?? ""}</span><span class="diff-sign">${marker}</span><span class="diff-txt">${escapeHTML(l.text)}</span></div>`;
    })
    .join("");

  container.innerHTML = `
    <div class="diff-shell">
      <div class="diff-header">
        <div><strong>Text Comparison</strong> · ${escapeHTML(leftName)} vs ${escapeHTML(rightName)}</div>
        <div class="diff-stats"><span class="diff-stat-add">+${adds} added</span> · <span class="diff-stat-del">-${dels} removed</span></div>
      </div>
      <div class="diff-body">${htmlRows}</div>
    </div>
  `;
}

export function renderImageOverlayCompare(
  container: HTMLElement,
  leftUrl: string,
  rightUrl: string,
  leftName: string,
  rightName: string
): void {
  container.innerHTML = `
    <div class="overlay-compare">
      <div class="overlay-bar">
        <span><strong>A:</strong> ${escapeHTML(leftName)}</span>
        <label class="overlay-slider-wrap">Split <input type="range" min="0" max="100" value="50" id="overlaySplitRange" /></label>
        <span><strong>B:</strong> ${escapeHTML(rightName)}</span>
      </div>
      <div class="overlay-stage">
        <img src="${leftUrl}" alt="${escapeHTML(leftName)}" class="overlay-img overlay-base" />
        <div class="overlay-top-wrap" id="overlayTopWrap" style="width:50%">
          <img src="${rightUrl}" alt="${escapeHTML(rightName)}" class="overlay-img overlay-top" />
        </div>
        <div class="overlay-divider" id="overlayDivider" style="left:50%"></div>
      </div>
    </div>
  `;
  const range = container.querySelector<HTMLInputElement>("#overlaySplitRange");
  const topWrap = container.querySelector<HTMLElement>("#overlayTopWrap");
  const divider = container.querySelector<HTMLElement>("#overlayDivider");
  range?.addEventListener("input", () => {
    const pct = `${range.value}%`;
    if (topWrap) topWrap.style.width = pct;
    if (divider) divider.style.left = pct;
  });
}
