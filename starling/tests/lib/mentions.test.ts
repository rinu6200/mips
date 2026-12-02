import {
  parseMentionsFromHTML,
  getUniqueUserIds,
  escapeMentionHTML,
} from "@/lib/mentions";

describe("lib/mentions", () => {
  test("parseMentionsFromHTML extracts username and userId from spans", () => {
    const html = `
      <p>Hello <span data-mention="sarah" data-user-id="u123">@sarah</span> and
      <span class="mention" data-user-id="u456" data-mention="john">@john</span>!</p>
    `;
    const mentions = parseMentionsFromHTML(html);
    expect(mentions).toEqual([
      { username: "sarah", userId: "u123" },
      { username: "john", userId: "u456" },
    ]);
  });

  test("parseMentionsFromHTML ignores spans missing data-mention or data-user-id", () => {
    const html = `<p><span data-mention="no-id">@no-id</span> and <span data-user-id="u1">missing</span></p>`;
    expect(parseMentionsFromHTML(html)).toEqual([]);
  });

  test("getUniqueUserIds returns deduplicated user IDs", () => {
    const html = `
      <p><span data-mention="sarah" data-user-id="u1">@sarah</span></p>
      <p><span data-mention="sarah" data-user-id="u1">@sarah</span></p>
      <p><span data-mention="mike" data-user-id="u2">@mike</span></p>
    `;
    expect(getUniqueUserIds(html)).toEqual(["u1", "u2"]);
  });

  test("escapeMentionHTML escapes &, <, >, \", ' characters", () => {
    expect(escapeMentionHTML(`Tom & <Jerry> "says" 'hi'`)).toBe(
      `Tom &amp; &lt;Jerry&gt; &quot;says&quot; &#39;hi&#39;`
    );
  });
});

