import {
  formatPriorityLabel,
  adfToText,
  adfToHtml,
  getDaysInCurrentStatus,
  mapJiraActivitiesToActivityItems,
  mapJiraTicketToTicketData,
  parseCustomLabels,
  htmlToAdf,
  isBlockNode,
  getInlineMark,
  getAlignmentMark,
  processInlineContainer,
  groupSiblingsIntoBlocks,
  normalizeS3DownloadUrl,
  toEditableDescriptionHtml,
} from "@/utils/jiraAdapter";

describe("jiraAdapter", () => {
  describe("formatPriorityLabel", () => {
    it("handles null, empty, or fallback priorities", () => {
      expect(formatPriorityLabel(null)).toBe("Medium");
      expect(formatPriorityLabel(undefined)).toBe("Medium");
      expect(formatPriorityLabel("")).toBe("Medium");
    });

    it("maps numeric priority IDs to standard labels", () => {
      expect(formatPriorityLabel("1")).toBe("Critical");
      expect(formatPriorityLabel("2")).toBe("High");
      expect(formatPriorityLabel("3")).toBe("Medium");
      expect(formatPriorityLabel("4")).toBe("Low");
      expect(formatPriorityLabel("5")).toBe("Low");
      expect(formatPriorityLabel("6")).toBe("Critical");
      expect(formatPriorityLabel("8")).toBe("Medium");
      expect(formatPriorityLabel("99")).toBe("99");
    });

    it("maps object priority shapes and labels", () => {
      expect(formatPriorityLabel({ name: "Highest" })).toBe("Critical");
      expect(formatPriorityLabel({ label: "Urgent Issue" })).toBe("Critical");
      expect(formatPriorityLabel("1-High Priority")).toBe("High");
      expect(formatPriorityLabel("Normal")).toBe("Medium");
      expect(formatPriorityLabel("lowest")).toBe("Low");
      expect(formatPriorityLabel("custom-type")).toBe("Custom-type");
    });
  });

  describe("adfToText", () => {
    it("converts adf nodes and inline cards to plain text", () => {
      expect(adfToText(null)).toBe("");
      expect(adfToText("plain string")).toBe("plain string");
      expect(adfToText({ type: "text", text: "Hello" })).toBe("Hello");
      expect(
        adfToText({
          type: "inlineCard",
          attrs: { url: "https://jira.example.com/browse/PROJ-123" },
        })
      ).toBe("PROJ-123");
      expect(
        adfToText({
          type: "inlineCard",
          attrs: { url: "https://external.com/page" },
        })
      ).toBe("https://external.com/page");
      expect(
        adfToText({
          type: "paragraph",
          content: [
            { type: "text", text: "First " },
            { type: "text", text: "Second" },
          ],
        })
      ).toBe("First Second");
    });
  });

  describe("adfToHtml", () => {
    it("handles empty nodes, strings, and parsed JSON string ADF", () => {
      expect(adfToHtml(null)).toBe("");
      expect(adfToHtml("Just text")).toBe("Just text");

      const jsonAdfString = JSON.stringify({
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: "Inside JSON" }],
          },
        ],
      });
      expect(adfToHtml(jsonAdfString)).toContain("Inside JSON");
    });

    it("replaces wikitext image markup with img tags", () => {
      const attachments = [
        { id: "101", filename: "screenshot.png" },
        { id: "102", filename: "inline-170000-0.png" },
      ];

      const htmlWithWiki = "Check this !screenshot.png! and !inline-170000-0.png|thumbnail!";
      const converted = adfToHtml(htmlWithWiki, attachments);
      expect(converted).toContain('/api/jira/attachments/101?filename=screenshot.png');
      expect(converted).toContain('/api/jira/attachments/102?filename=inline-170000-0.png');
    });

    it("converts structured ADF documents into HTML", () => {
      const adf = {
        type: "doc",
        content: [
          {
            type: "heading",
            attrs: { level: 2 },
            content: [{ type: "text", text: "Heading 2" }],
          },
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: "Bold & Italic",
                marks: [{ type: "strong" }, { type: "em" }, { type: "underline" }, { type: "strike" }],
              },
              {
                type: "text",
                text: "Link",
                marks: [{ type: "link", attrs: { href: "https://example.com" } }],
              },
              {
                type: "text",
                text: "Code",
                marks: [{ type: "code" }],
              },
            ],
          },
          {
            type: "bulletList",
            content: [
              {
                type: "listItem",
                content: [{ type: "paragraph", content: [{ type: "text", text: "Item 1" }] }],
              },
            ],
          },
          {
            type: "orderedList",
            content: [
              {
                type: "listItem",
                content: [{ type: "paragraph", content: [{ type: "text", text: "Item A" }] }],
              },
            ],
          },
          {
            type: "blockquote",
            content: [{ type: "paragraph", content: [{ type: "text", text: "Quote" }] }],
          },
          {
            type: "codeBlock",
            attrs: { language: "typescript" },
            content: [{ type: "text", text: "const x = 1;" }],
          },
          {
            type: "rule",
          },
        ],
      };

      const html = adfToHtml(adf);
      expect(html).toContain("Heading 2");
      expect(html).toContain("Bold & Italic");
      expect(html).toContain('href="https://example.com"');
      expect(html).toContain("Code");
      expect(html).toContain("Item 1");
      expect(html).toContain("Item A");
      expect(html).toContain("Quote");
      expect(html).toContain("const x = 1;");
      expect(html).toContain("<hr");
    });
  });

  describe("getDaysInCurrentStatus", () => {
    it("returns null when changelog and createdAt are missing", () => {
      expect(getDaysInCurrentStatus(null)).toBeNull();
      expect(getDaysInCurrentStatus([], "invalid-date")).toBeNull();
    });

    it("calculates days from latest status change entry", () => {
      const pastDate = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
      const rawChangelog = {
        histories: [
          {
            created: pastDate,
            items: [{ field: "status", from: "1", to: "2" }],
          },
        ],
      };

      const days = getDaysInCurrentStatus(rawChangelog);
      expect(days).toBeGreaterThanOrEqual(2);
      expect(days).toBeLessThanOrEqual(4);
    });

    it("falls back to createdAt when status never changed", () => {
      const pastDate = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString();
      const rawChangelog = { histories: [] };

      const days = getDaysInCurrentStatus(rawChangelog, pastDate);
      expect(days).toBeGreaterThanOrEqual(4);
      expect(days).toBeLessThanOrEqual(6);
    });
  });

  describe("mapJiraActivitiesToActivityItems", () => {
    it("handles empty or invalid activities gracefully", () => {
      expect(mapJiraActivitiesToActivityItems(null)).toEqual([]);
      expect(mapJiraActivitiesToActivityItems({})).toEqual([]);
    });

    it("maps status, assignee, and attachment activities correctly", () => {
      const jiraActivities = [
        {
          id: "act-1",
          author: { displayName: "Alice Smith" },
          created: "2026-11-01T10:00:00.000Z",
          items: [
            { field: "status", fromString: "Open", toString: "In Progress" },
            { field: "assignee", fromString: "none", toString: "Bob" },
            { field: "attachment", toString: "file.png (10 MB)" },
            { field: "priority", fromString: "Low", toString: "High" },
          ],
        },
      ];

      const mapped = mapJiraActivitiesToActivityItems(jiraActivities);
      expect(mapped).toHaveLength(1);
      expect(mapped[0].user.name).toBe("Alice Smith");
      expect(mapped[0].description).toContain("changed status from Open to In Progress");
      expect(mapped[0].description).toContain("assigned ticket to Bob");
      expect(mapped[0].description).toContain("added attachment: file.png");
      expect(mapped[0].description).toContain("updated priority from Low to High");
    });
  });

  describe("mapJiraTicketToTicketData", () => {
    it("transforms raw Jira ticket into normalized TicketData", () => {
      const rawTicket = {
        id: "10001",
        key: "SUP-999",
        summary: "Cannot access server",
        description: {
          type: "doc",
          content: [{ type: "paragraph", content: [{ type: "text", text: "Help needed" }] }],
        },
        status: { name: "Open" },
        priority: { name: "High" },
        created: "2026-11-01T08:00:00.000Z",
        updated: "2026-11-02T09:00:00.000Z",
        assignee: { displayName: "Agent Cooper", emailAddress: "cooper@mips.com" },
        reporter: { displayName: "John Doe", emailAddress: "john@customer.com" },
        organizations: [{ id: "org-1", name: "Customer Org" }],
        components: [{ name: "License Server" }],
        labels: ["urgent", "evaluation"],
        customLabels: ["licensing", "customer priority"],
        attachment: [
          {
            id: "att-1",
            filename: "log.txt",
            size: 1024,
            mimeType: "text/plain",
            created: "2026-11-01T08:30:00.000Z",
          },
        ],
        comments: [
          {
            id: "comm-1",
            author: { displayName: "Support Bot", emailAddress: "bot@mips.com" },
            body: "Ticket created successfully",
            created: "2026-11-01T08:05:00.000Z",
            jsmInternal: false,
          },
        ],
      };

      const ticketData = mapJiraTicketToTicketData(rawTicket);
      expect(ticketData.id).toBe("SUP-999");
      expect(ticketData.title).toBe("Cannot access server");
      expect(ticketData.status).toBe("Open");
      expect(ticketData.priority).toBe("High");
      expect(ticketData.assignee.name).toBe("Agent Cooper");
      expect(ticketData.organization).toBe("Customer Org");
      expect(ticketData.customLabels).toEqual(["licensing", "customer priority"]);
      expect(ticketData.attachments).toHaveLength(1);
      expect(ticketData.attachments![0].name).toBe("log.txt");
      expect(ticketData.messages).toHaveLength(1);
      expect(ticketData.messages[0].content).toContain("Ticket created successfully");
    });
  });

  describe("HTML to ADF Conversion Helpers", () => {
    it("identifies block nodes correctly", () => {
      const div = document.createElement("div");
      const span = document.createElement("span");
      const p = document.createElement("p");
      const h1 = document.createElement("h1");

      expect(isBlockNode(div)).toBe(true);
      expect(isBlockNode(p)).toBe(true);
      expect(isBlockNode(h1)).toBe(true);
      expect(isBlockNode(span)).toBe(false);
    });

    it("extracts inline marks from elements", () => {
      const strong = document.createElement("strong");
      const em = document.createElement("em");
      const u = document.createElement("u");
      const s = document.createElement("s");
      const a = document.createElement("a");
      a.setAttribute("href", "https://mips.com");

      expect(getInlineMark(strong)).toEqual({ type: "strong" });
      expect(getInlineMark(em)).toEqual({ type: "em" });
      expect(getInlineMark(u)).toEqual({ type: "underline" });
      expect(getInlineMark(s)).toEqual({ type: "strike" });
      expect(getInlineMark(a)).toEqual({ type: "link", attrs: { href: "https://mips.com" } });
    });

    it("extracts text alignment marks", () => {
      const p = document.createElement("p");
      p.style.textAlign = "center";
      expect(getAlignmentMark(p)).toEqual({ type: "alignment", attrs: { align: "center" } });
    });

    it("converts HTML elements into ADF block nodes via htmlToAdf", () => {
      const container = document.createElement("div");
      container.innerHTML = `
        <h1>Title</h1>
        <p>Paragraph with <strong>bold</strong> and <a href="https://test.com">link</a></p>
        <ul>
          <li>Bullet 1</li>
        </ul>
        <blockquote>Quote block</blockquote>
        <pre><code class="language-js">console.log(1);</code></pre>
        <hr />
      `;

      const blocks = groupSiblingsIntoBlocks(container.childNodes);
      expect(blocks.some((b: any) => b.type === "heading")).toBe(true);
      expect(blocks.some((b: any) => b.type === "paragraph")).toBe(true);
      expect(blocks.some((b: any) => b.type === "bulletList")).toBe(true);
      expect(blocks.some((b: any) => b.type === "blockquote")).toBe(true);
      expect(blocks.some((b: any) => b.type === "codeBlock")).toBe(true);
      expect(blocks.some((b: any) => b.type === "rule")).toBe(true);
    });

    it("converts HTML tables by extracting paragraphs gracefully", () => {
      const container = document.createElement("div");
      container.innerHTML = `
        <table>
          <thead>
            <tr>
              <th>Header 1</th>
              <th>Header 2</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Cell 1</td>
              <td>Cell 2</td>
            </tr>
          </tbody>
        </table>
      `;

      const blocks = groupSiblingsIntoBlocks(container.childNodes);
      expect(blocks.length).toBeGreaterThan(0);
      expect(blocks.some((b: any) => b.type === "paragraph")).toBe(true);
    });

    it("converts HTML images into ADF mediaSingle and media nodes", () => {
      const container = document.createElement("div");
      container.innerHTML = `<img src="screenshot.png" alt="screenshot.png" />`;

      const attachmentMap = { "screenshot.png": "media-uuid-123" };
      const blocks = groupSiblingsIntoBlocks(container.childNodes, attachmentMap);
      const mediaSingleBlock = blocks.find((b: any) => b.type === "mediaSingle");
      expect(mediaSingleBlock).toBeDefined();
      expect(mediaSingleBlock.content[0].type).toBe("media");
      expect(mediaSingleBlock.content[0].attrs.id).toBe("media-uuid-123");
    });
  });

  describe("adfToHtml rich node rendering", () => {
    it("renders ADF tables by flattening cell contents into HTML", () => {
      const adfTable = {
        type: "table",
        content: [
          {
            type: "tableRow",
            content: [
              {
                type: "tableHeader",
                content: [{ type: "paragraph", content: [{ type: "text", text: "Col 1" }] }],
              },
            ],
          },
          {
            type: "tableRow",
            content: [
              {
                type: "tableCell",
                content: [{ type: "paragraph", content: [{ type: "text", text: "Val 1" }] }],
              },
            ],
          },
        ],
      };

      const html = adfToHtml(adfTable);
      expect(html).toContain("Col 1");
      expect(html).toContain("Val 1");
    });

    it("renders ADF media nodes for images and downloadable documents", () => {
      const attachments = [
        { id: "att-img-1", filename: "diagram.png", mimeType: "image/png" },
        { id: "att-doc-1", filename: "manual.pdf", mimeType: "application/pdf" },
      ];

      const adfMediaImage = {
        type: "mediaSingle",
        content: [
          {
            type: "media",
            attrs: { id: "att-img-1", alt: "diagram.png", width: 400, height: 300 },
          },
        ],
      };

      const htmlImg = adfToHtml(adfMediaImage, attachments);
      expect(htmlImg).toContain("<img");
      expect(htmlImg).toContain("/api/jira/attachments/att-img-1?filename=diagram.png");
      expect(htmlImg).toContain("width: 400px;");

      const adfMediaDoc = {
        type: "mediaSingle",
        content: [
          {
            type: "media",
            attrs: { id: "att-doc-1", alt: "manual.pdf" },
          },
        ],
      };

      const htmlDoc = adfToHtml(adfMediaDoc, attachments);
      expect(htmlDoc).toContain("<a href=\"/api/jira/attachments/att-doc-1?filename=manual.pdf\"");
      expect(htmlDoc).toContain("manual.pdf");
    });

    it("renders mentions, inline cards, code blocks, and ordered lists in ADF", () => {
      const adfDoc = {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              { type: "mention", attrs: { id: "user-123", text: "@Alice" } },
              { type: "inlineCard", attrs: { url: "https://jira.example.com/browse/PROJ-456" } },
              { type: "hardBreak" },
            ],
          },
          {
            type: "codeBlock",
            attrs: { language: "typescript" },
            content: [{ type: "text", text: "const x = 1;" }],
          },
          {
            type: "orderedList",
            content: [
              {
                type: "listItem",
                content: [{ type: "paragraph", content: [{ type: "text", text: "Step 1" }] }],
              },
            ],
          },
        ],
      };

      const html = adfToHtml(adfDoc);
      expect(html).toContain("data-mention=\"Alice\"");
      expect(html).toContain("PROJ-456");
      expect(html).toContain("<br />");
      expect(html).toContain("<pre");
      expect(html).toContain("const x = 1;");
      expect(html).toContain("<ol");
      expect(html).toContain("Step 1");
    });

    it("resolves inline attachment images from DOM and wikitext markup in adfToHtml", () => {
      const attachments = [
        { id: "101", filename: "screenshot.png", name: "screenshot.png" },
        { id: "102", filename: "inline-12345-1.png", name: "inline-12345-1.png" },
        { id: "103", filename: "linked-doc.pdf", name: "linked-doc.pdf" },
      ];

      // Test DOM img resolution
      const adfWithImg = {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: "Here is image: ",
              },
            ],
          },
        ],
      };

      const htmlWithProxy = adfToHtml(
        "<p><img src=\"/secure/attachment/101/screenshot.png\" alt=\"screenshot.png\" /></p>",
        attachments as any
      );
      expect(htmlWithProxy).toContain("/api/jira/attachments/101?filename=screenshot.png");
      expect(htmlWithProxy).toContain('data-attachment-id="101"');

      // Test wikitext inline resolution
      const htmlWiki = adfToHtml(
        "<p>See !inline-12345-1.png|thumbnail! for details</p>",
        attachments as any
      );
      expect(htmlWiki).toContain("/api/jira/attachments/102?filename=inline-12345-1.png");

      // Test text link mark pointing to attachment
      const adfWithLinkedDoc = {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: "linked-doc.pdf",
                marks: [
                  {
                    type: "link",
                    attrs: { href: "https://jira.example.com/secure/attachments/103" },
                  },
                ],
              },
            ],
          },
        ],
      };
      const htmlLinked = adfToHtml(adfWithLinkedDoc, attachments as any);
      expect(htmlLinked).toContain("linked-doc.pdf");
      expect(htmlLinked).toContain("/api/jira/attachments/103?filename=linked-doc.pdf");
    });

    it("extracts S3 attachments from ticket properties, comments, and description", () => {
      const rawTicket = {
        id: "TICK-900",
        key: "TICK-900",
        created: "2026-01-01T10:00:00Z",
        properties: {
          s3_attachments: [
            {
              name: "firmware.bin",
              url: "https://bucket.s3.amazonaws.com/TICK-900/firmware.bin",
              isGtc: false,
              timestamp: 1704103200000,
            },
            {
              name: "gtc-spec.pdf",
              url: "https://bucket.s3.amazonaws.com/TICK-900/gtc/gtc-spec.pdf",
              isGtc: true,
              timestamp: 1704103300000,
            },
          ],
        },
        description: "Overview [[S3_ATTACHMENT|manual.pdf|https://bucket.s3.us-west-2.amazonaws.com/TICK-900/manual.pdf]]",
        comments: [
          {
            id: "comm-1",
            created: "2026-01-02T12:00:00Z",
            author: { displayName: "Support Engineer" },
            body: {
              type: "doc",
              content: [
                {
                  type: "mediaGroup",
                  content: [
                    { type: "media", attrs: { id: "media-uuid-1", type: "file" } },
                  ],
                },
                {
                  type: "paragraph",
                  content: [
                    { type: "text", text: "Patch file: [[S3_ATTACHMENT|patch.diff|https://bucket.s3.amazonaws.com/TICK-900/patch.diff]]" },
                  ],
                },
              ],
            },
          },
        ],
        attachment: [
          {
            id: "att-55",
            mediaId: "media-uuid-1",
            filename: "attached-log.txt",
            created: "2026-01-02T12:00:00Z",
          },
        ],
      };

      const ticketData = mapJiraTicketToTicketData(rawTicket as any);

      // Verify S3 attachments extracted
      const attNames = ticketData.attachments!.map((a: any) => a.name);
      expect(attNames).toContain("firmware.bin");
      expect(attNames).toContain("gtc-spec.pdf");
      expect(attNames).toContain("manual.pdf");

      const gtcAtt = ticketData.attachments!.find((a: any) => a.name === "gtc-spec.pdf");
      expect(gtcAtt?.isGtc).toBe(true);

      // Verify comment processing and attachment stripping
      expect(ticketData.messages.length).toBeGreaterThan(0);
      const commentMsg = ticketData.messages[0];
      expect(commentMsg.content).not.toContain("[[S3_ATTACHMENT");
    });

    it("converts HTML styled text, mentions, and images with dimensions to ADF", () => {
      // 1. Text with color in SPAN
      const div1 = document.createElement("div");
      div1.innerHTML = '<p><span style="color: rgb(255, 0, 0);">Red Text</span> and <span style="color: black;">Black Text</span></p>';
      const adfColor = htmlToAdf(div1);
      const colorMarks = (adfColor[0] as any).content[0].marks;
      expect(colorMarks).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ type: "textColor", attrs: { color: "#ff0000" } }),
        ])
      );

      // 2. Mention SPAN and hardBreak BR
      const div2 = document.createElement("div");
      div2.innerHTML = '<p><span data-mention="Charlie" data-user-id="usr-charlie">@Charlie</span><br />Next line</p>';
      const adfMention = htmlToAdf(div2);
      const inlines = (adfMention[0] as any).content;
      expect(inlines[0]).toEqual({
        type: "mention",
        attrs: { id: "usr-charlie", text: "@Charlie", accessLevel: "" },
      });
      expect(inlines[1]).toEqual({ type: "hardBreak" });

      // 3. Image with width and height styles
      const img = document.createElement("img");
      img.setAttribute("src", "/api/jira/attachments/888");
      img.setAttribute("alt", "Diagram");
      img.style.width = "450px";
      img.style.height = "250px";
      const adfImg = htmlToAdf(img);
      expect(adfImg[0].type).toBe("mediaSingle");
      const mediaNode = (adfImg[0] as any).content[0];
      expect(mediaNode.attrs.alt).toContain("Diagram|width=450|height=250");
      expect(mediaNode.attrs.id).toBe("888");

      // 4. Image with external URL non-UUID
      const img2 = document.createElement("img");
      img2.setAttribute("src", "https://example.com/external.png");
      img2.setAttribute("alt", "External");
      const formalAttachments = [
        { name: "https://example.com/external.png", id: "123", content: "https://jira.example.com/external.png" },
      ];
      const adfExternal = htmlToAdf(img2, {}, formalAttachments as any);
      expect(adfExternal[0].type).toBe("mediaSingle");
      const extMedia = (adfExternal[0] as any).content[0];
      expect(extMedia.attrs.type).toBe("external");
      expect(extMedia.attrs.url).toBe("https://jira.example.com/external.png");
    });

    it("covers timestamp wikitext fallback, JSON text node, media dimension/partial/unknown fallbacks, watchers, internalCc, and commented prefix", () => {
      const attachments = [
        { id: "501", filename: "inline-99999-1-extra.png", mimeType: "image/png" },
        { id: "502", filename: "my-partial-shot.png", mimeType: "image/png" },
      ];

      // Secondary timestamp pass on HTML string
      const tsHtml = adfToHtml("<p>!inline-99999-1.png|thumbnail!</p>", attachments as any);
      expect(tsHtml).toContain("/api/jira/attachments/501");

      // JSON string inside ADF text node + wikitext inside text node + size-only text node
      const nestedAdf = {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              { type: "text", text: '{"type":"paragraph","content":[{"type":"text","text":"Inner JSON"}]}' },
              { type: "text", text: "Check !inline-99999-1-extra.png!" },
            ],
          },
          {
            type: "media",
            attrs: { id: "unknown-id", alt: "partial|width=200|height=100" },
          },
          {
            type: "media",
            attrs: { id: "UNKNOWN_MEDIA_123", alt: "" },
          },
          {
            type: "media",
            attrs: { id: "missing-999", alt: "nonexistent" },
          },
        ],
      };
      const out = adfToHtml(nestedAdf, attachments as any);
      expect(out).toContain("Inner JSON");
      expect(out).toContain("width: 200px");
      expect(out).not.toContain("UNKNOWN_MEDIA_123");

      // watchers, internalCc, and "Name (email) commented:" stripping
      const mapped = mapJiraTicketToTicketData({
        id: "T-777",
        key: "T-777",
        created: "2026-01-01T00:00:00Z",
        watchers: ["w1@mips.com", { displayName: "Watcher Bob", emailAddress: "bob@mips.com", accountId: "acc-bob" }],
        fields: {
          customfield_internal_cc: ["cc1@mips.com", { name: "CC Two" }],
        },
        comments: [
          {
            id: "c-1",
            created: "2026-01-02T00:00:00Z",
            author: { displayName: "System Bot" },
            body: {
              type: "doc",
              content: [
                { type: "paragraph", content: [{ type: "text", text: "Alice (alice@mips.com) commented:" }] },
                { type: "paragraph", content: [{ type: "text", text: "Actual body" }] },
              ],
            },
          },
        ],
      }, { custom_fields: { internal_cc: "customfield_internal_cc" } } as any);

      expect(mapped.watchers.length).toBe(2);
      expect(mapped.internalCc?.length).toBe(2);
      expect(mapped.messages[0].author.name).toBe("Alice");
      expect(mapped.messages[0].content).toContain("Actual body");
      expect(mapped.messages[0].content).not.toContain("commented:");
    });

    it("covers remaining branches: size-only text, invalid S3 URLs, non-array org, inline image skips, block container, and DOM conversions", () => {
      // 1. Line 180: adfToHtml with text node containing only size metadata
      const sizeOnlyAdf = {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: " (10.23 MB)" }],
          },
        ],
      };
      expect(adfToHtml(sizeOnlyAdf)).toBe("");

      // 2. Line 489, 504, 559, 591, 726, 755, 774, 836 in mapJiraTicketToTicketData
      const consoleSpy = jest.spyOn(console, "error").mockImplementation(() => { });

      const ticketWithSpecialBranches = {
        id: "T-999",
        key: "T-999",
        created: "2026-01-01T00:00:00Z",
        // non-array orgData with null organizationId -> lines 489, 504
        organizations: { name: "Single Org", id: "null" },
        // invalid S3 URL in properties -> line 836
        properties: {
          s3_attachments: [
            {
              id: "s3-bad-prop",
              name: "bad-prop.pdf",
              url: "s3.amazonaws.com/no-protocol",
            },
          ],
        },
        // invalid S3 URL in description -> line 591
        description: "Desc with [[S3_ATTACHMENT|bad-desc.pdf|s3.amazonaws.com/invalid-desc]]",
        // comment with inline- attachment and duplicate attachment in HTML -> lines 559, 726, 755, 774
        attachments: [
          { id: "101", filename: "inline-photo.png", name: "inline-photo.png" },
          { id: "102", filename: "regular.pdf", name: "regular.pdf" },
        ],
        comments: [
          {
            id: "c-999",
            created: "2026-01-02T00:00:00Z",
            body: {
              type: "doc",
              content: [
                {
                  type: "mediaGroup",
                  content: [{ type: "media", attrs: { id: "101" } }, { type: "media", attrs: { id: "102" } }],
                },
                {
                  type: "paragraph",
                  content: [
                    {
                      type: "text",
                      text: "Comment with inline: <img data-attachment-id=\"102\" src=\"/api/jira/attachments/102\" /> [[S3_ATTACHMENT|bad-comm.pdf|s3.us-west-2.amazonaws.com/invalid-comm]]",
                    },
                  ],
                },
              ],
            },
          },
        ],
      };

      const mapped = mapJiraTicketToTicketData(ticketWithSpecialBranches as any);
      expect(mapped.organization).toBe("Single Org");
      expect(mapped.organizationId).toBeUndefined();
      consoleSpy.mockRestore();

      // processInlineContainer direct test (Line 1050)
      const containerDiv = document.createElement("div");
      containerDiv.innerHTML = '<span data-mention="user123">@Alice</span><span>Plain</span>';
      const inlineAdf = processInlineContainer(containerDiv);
      expect(inlineAdf.length).toBe(2);

      // 3. Line 996: isBlockNode on a span containing an <img>
      const spanContainer = document.createElement("span");
      spanContainer.innerHTML = '<img src="pic.jpg" alt="test" />';
      expect(isBlockNode(spanContainer)).toBe(true);

      // 4. Lines 1105-1109: htmlToAdf on a TEXT_NODE
      const textNode = document.createTextNode("Plain Text Content");
      const textBlocks = htmlToAdf(textNode);
      expect(textBlocks).toEqual([
        { type: "paragraph", content: [{ type: "text", text: "Plain Text Content" }] },
      ]);

      // 5. Lines 1185, 1192: htmlToAdf with width/height attributes
      const imgWithDimensions = document.createElement("img");
      imgWithDimensions.setAttribute("src", "https://cdn.example.com/logo.png");
      imgWithDimensions.setAttribute("width", "300px");
      imgWithDimensions.setAttribute("height", "150px");
      imgWithDimensions.setAttribute("data-media-id", "media-custom-id");
      const imgBlocks = htmlToAdf(imgWithDimensions);
      expect(imgBlocks[0].content[0].attrs.alt).toContain("width=300");
      expect(imgBlocks[0].content[0].attrs.alt).toContain("height=150");

      // 6. Line 1242: htmlToAdf on an unresolved image (no jiraId match)
      const unresolvedImg = document.createElement("img");
      unresolvedImg.setAttribute("src", "unresolved.png");
      const unresolvedBlocks = htmlToAdf(unresolvedImg);
      expect(unresolvedBlocks[0].content[0].attrs.id).toBe("unresolved.png");

      // 7. Line 1269: htmlToAdf on non-block, non-inline node like button
      const buttonNode = document.createElement("button");
      buttonNode.textContent = "Click Me";
      const buttonBlocks = htmlToAdf(buttonNode);
      expect(buttonBlocks).toEqual([]);
    });
  });

  describe("normalizeS3DownloadUrl", () => {
    it("handles null, empty, or undefined URLs safely", () => {
      expect(normalizeS3DownloadUrl("")).toBe("");
      expect(normalizeS3DownloadUrl(null as any)).toBeNull();
      expect(normalizeS3DownloadUrl(undefined as any)).toBeUndefined();
    });

    it("preserves already relative download URLs", () => {
      const relativeUrl = "/api/jira/attachments/s3/download?objectKey=PROJ-1%2Fuuid%2Fsample.pdf";
      expect(normalizeS3DownloadUrl(relativeUrl)).toBe(relativeUrl);
    });

    it("normalizes localhost download URLs to relative paths", () => {
      const localhostUrl = "http://localhost:3000/api/jira/attachments/s3/download?objectKey=PROJ-1%2Fuuid%2Fsample.pdf";
      expect(normalizeS3DownloadUrl(localhostUrl)).toBe(
        "/api/jira/attachments/s3/download?objectKey=PROJ-1%2Fuuid%2Fsample.pdf"
      );
    });

    it("normalizes production/staging host download URLs to relative paths", () => {
      const stagingUrl = "https://staging.starling.mips.com/api/jira/attachments/s3/download?objectKey=UN-100%2Fuuid%2Fcrash.log";
      expect(normalizeS3DownloadUrl(stagingUrl)).toBe(
        "/api/jira/attachments/s3/download?objectKey=UN-100%2Fuuid%2Fcrash.log"
      );
    });

    it("transforms direct s3.amazonaws.com URLs to relative download URLs", () => {
      const s3Url = "https://starling-bucket.s3.amazonaws.com/PROJ-1/uuid/file.png";
      expect(normalizeS3DownloadUrl(s3Url)).toBe(
        "/api/jira/attachments/s3/download?objectKey=PROJ-1%2Fuuid%2Ffile.png"
      );
    });

    it("transforms regional s3.us-west-2.amazonaws.com URLs to relative download URLs", () => {
      const s3RegionalUrl = "https://my-bucket.s3.us-west-2.amazonaws.com/PROJ-2/gtc/uuid/doc.docx";
      expect(normalizeS3DownloadUrl(s3RegionalUrl)).toBe(
        "/api/jira/attachments/s3/download?objectKey=PROJ-2%2Fgtc%2Fuuid%2Fdoc.docx"
      );
    });

    it("leaves unrelated URLs untouched", () => {
      const jiraUrl = "https://jira.mips.com/browse/PROJ-1";
      expect(normalizeS3DownloadUrl(jiraUrl)).toBe(jiraUrl);
    });

    it("handles malformed URLs gracefully by returning the raw string", () => {
      const malformedUrl = "http://[invalid-host]:99999/api/jira/attachments/s3/download";
      expect(normalizeS3DownloadUrl(malformedUrl)).toBe(malformedUrl);
    });
  });

  describe("toEditableDescriptionHtml", () => {
    const pdf = { id: "22096", filename: "GF Template v4.0.pdf", mimeType: "application/pdf" };

    it("collapses a rendered file card into a single plain filename link", () => {
      const rendered = adfToHtml({
        type: "doc",
        content: [
          { type: "heading", attrs: { level: 3 }, content: [{ type: "text", text: "Completed questionnaire" }] },
          { type: "mediaGroup", content: [{ type: "media", attrs: { id: "22096", type: "file" } }] },
          { type: "paragraph", content: [{ type: "text", text: "After" }] },
        ],
      }, [pdf], "UN-8090");

      const doc = new DOMParser().parseFromString(toEditableDescriptionHtml(rendered), "text/html");
      const links = doc.querySelectorAll("a");

      expect(links).toHaveLength(1);
      expect(links[0].textContent).toBe("GF Template v4.0.pdf");
      expect(links[0].getAttribute("href")).toContain("/api/jira/attachments/22096");
      expect(links[0].parentElement?.tagName).toBe("P");
      expect(doc.querySelector("br, svg, div")).toBeNull();
      expect(doc.body.lastElementChild?.textContent).toBe("After");
    });

    it("collapses a linked attachment card into a filename link", () => {
      const rendered = adfToHtml({
        type: "paragraph",
        content: [{ type: "text", text: "GF Template v4.0.pdf", marks: [{ type: "link", attrs: { href: "https://jira/attachments/22096" } }] }],
      }, [pdf], "UN-8090");

      const doc = new DOMParser().parseFromString(toEditableDescriptionHtml(rendered), "text/html");
      const links = doc.querySelectorAll("a");

      expect(links).toHaveLength(1);
      expect(links[0].textContent).toBe("GF Template v4.0.pdf");
      expect(doc.querySelector("br, svg")).toBeNull();
    });

    it("turns text newlines into line breaks except inside code blocks", () => {
      expect(toEditableDescriptionHtml("<p>one\ntwo</p><pre><code>a\nb</code></pre>"))
        .toBe("<p>one<br>two</p><pre><code>a\nb</code></pre>");
    });
  });

  describe("Jira attachment URL ticketKey propagation", () => {
    it("appends ticketKey to mapped Jira attachment URLs in description, comments, and attachments", () => {
      const mapped = mapJiraTicketToTicketData({
        id: "TICK-777",
        key: "TICK-777",
        summary: "Test Ticket",
        status: "Open",
        attachments: [
          { id: "555", filename: "report.pdf", created: "2026-01-01T10:00:00Z" },
          { id: "556", mediaId: "media-556", filename: "shot.png", mimeType: "image/png" },
        ],
        description: {
          type: "doc",
          content: [{ type: "media", attrs: { id: "556", alt: "shot.png" } }],
        },
        comments: [
          {
            id: "c1",
            author: { displayName: "User" },
            created: "2026-01-01T11:00:00Z",
            body: {
              type: "doc",
              content: [
                { type: "mediaGroup", content: [{ type: "media", attrs: { id: "media-556" } }] },
              ],
            },
          },
        ],
      });

      expect(mapped.attachments?.[0].url).toBe("/api/jira/attachments/555?filename=report.pdf&ticketKey=TICK-777");
      expect(mapped.description).toContain("/api/jira/attachments/556?filename=shot.png&ticketKey=TICK-777");
      expect(mapped.messages[0].attachments?.[0].url).toBe("/api/jira/attachments/556?filename=shot.png&ticketKey=TICK-777");
    });

    it("preserves mimeType on S3 attachments when provided by the backend", () => {
      const mapped = mapJiraTicketToTicketData({
        id: "TICK-778",
        key: "TICK-778",
        summary: "S3 MIME Ticket",
        status: "Open",
        attachments: [],
        properties: {
          s3_attachments: [
            {
              id: "s3-img-1",
              name: "extensionless-screenshot",
              url: "/api/jira/attachments/s3/download?objectKey=TICK-778%2Fabc%2Fextensionless-screenshot",
              mimeType: "image/png",
            },
          ],
        },
        description: {
          type: "doc",
          content: [
            {
              type: "paragraph",
              content: [{ type: "text", text: "See !extensionless-screenshot!" }],
            },
          ],
        },
        comments: [],
      } as any);

      expect(mapped.attachments?.[0].mimeType).toBe("image/png");
      expect(mapped.attachments?.[0].isInline).toBe(true);
    });
  });

  describe("parseCustomLabels", () => {
    it("handles null, undefined, and empty values gracefully", () => {
      expect(parseCustomLabels(null)).toEqual([]);
      expect(parseCustomLabels(undefined)).toEqual([]);
      expect(parseCustomLabels("")).toEqual([]);
      expect(parseCustomLabels([])).toEqual([]);
    });

    it("parses comma-separated strings and trims whitespace", () => {
      expect(parseCustomLabels("label-1, label-2 , label-3")).toEqual([
        "label-1",
        "label-2",
        "label-3",
      ]);
    });

    it("parses string arrays and drops empty entries", () => {
      expect(parseCustomLabels(["  label-a ", "", "label-b  "])).toEqual([
        "label-a",
        "label-b",
      ]);
    });

    it("parses object arrays with value, name, or label keys", () => {
      const raw = [
        { value: "Board Bringup" },
        { name: "Hardware Bug" },
        { label: "Urgent" },
        { other: "invalid" },
      ];
      expect(parseCustomLabels(raw)).toEqual([
        "Board Bringup",
        "Hardware Bug",
        "Urgent",
      ]);
    });

    it("deduplicates case-insensitively while preserving first display casing", () => {
      const raw = [
        { value: "Board Bringup" },
        "board bringup",
        "BOARD BRINGUP",
        "urgent",
        { value: "Urgent" },
      ];
      expect(parseCustomLabels(raw)).toEqual([
        "Board Bringup",
        "urgent",
      ]);
    });

    it("handles single objects with value or name", () => {
      expect(parseCustomLabels({ value: "SingleLabel" })).toEqual(["SingleLabel"]);
      expect(parseCustomLabels({ name: "NamedLabel" })).toEqual(["NamedLabel"]);
    });
  });

  describe("adfToHtml XSS sanitization and formatting preservation", () => {
    it("escapes script/html payloads in text nodes and unsafe attributes while preserving valid ADF formatting", () => {
      const adf = {
        type: "doc",
        content: [
          {
            type: "heading",
            attrs: { level: "2><script>alert(1)</script>" },
            content: [{ type: "text", text: "Section <Title>" }],
          },
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: 'Safe <script>alert(1)</script>',
                marks: [
                  { type: "strong" },
                  { type: "link", attrs: { href: "https://example.com/docs" } },
                  { type: "textColor", attrs: { color: "#134E48" } },
                ],
              },
              {
                type: "text",
                text: "Blocked JS Link",
                marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }],
              },
              {
                type: "text",
                text: "Blocked Color",
                marks: [{ type: "textColor", attrs: { color: "red; background:url(javascript:alert(1))" } }],
              },
            ],
          },
          {
            type: "paragraph",
            content: [
              { type: "mention", attrs: { id: 'u1" onclick="alert(1)', text: "@Alice<img src=x onerror=alert(1)>" } },
              { type: "inlineCard", attrs: { url: "<img src=x onerror=alert(1)>" } },
            ],
          },
        ],
      };

      const html = adfToHtml(adf);

      expect(html).toContain("<h1 ");
      expect(html).toContain("Section &lt;Title&gt;");
      expect(html).toContain('<strong class="font-semibold text-neutral-600 dark:text-neutral-500">');
      expect(html).toContain('href="https://example.com/docs"');
      expect(html).toContain('style="color: #134E48"');
      expect(html).not.toContain("<script>");
      expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
      expect(html).not.toContain("javascript:");
      expect(html).toContain("Blocked JS Link");
      expect(html).not.toContain("background:url");
      expect(html).toContain("Blocked Color");
      expect(html).not.toContain('onclick="alert(1)"');
      expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    });

    it("sanitizes raw string fallback HTML while keeping legitimate markup and wikitext images", () => {
      const attachments = [{ id: "101", filename: 'pic".png' }];
      const dirty = '<p><strong>Intro</strong></p><script>alert(1)</script><style>body{display:none}</style><img src="x" onerror="alert(1)" /><a href="javascript:alert(1)">bad</a>!pic".png!';

      const html = adfToHtml(dirty, attachments, "TICK-1");

      expect(html).toContain("<p><strong>Intro</strong></p>");
      expect(html).not.toContain("<script>");
      expect(html).not.toContain("<style>");
      expect(html).not.toContain("onerror");
      expect(html).not.toContain("javascript:");
      expect(html).toContain("/api/jira/attachments/101?filename=pic%22.png&amp;ticketKey=TICK-1");
    });

    it("ignores non-numeric media height to prevent style attribute breakouts", () => {
      const html = adfToHtml(
        {
          type: "doc",
          content: [
            {
              type: "media",
              attrs: { id: "m1", width: "200", height: '100px" onerror="alert(1)' },
            },
          ],
        },
        [{ id: "att-1", mediaId: "m1", filename: "shot.png", mimeType: "image/png" }],
        "TICK-9"
      );

      expect(html).toContain("width: 200px; height: auto;");
      expect(html).not.toContain("onerror");
    });
  });

  describe("trainingProduct mapping", () => {
    it("maps top-level trainingProduct and custom field fallback", () => {
      const mockConfig = { custom_fields: { training_product: "customfield_99999" } } as any;
      const fromTopLevel = mapJiraTicketToTicketData(
        {
          key: "TEST-3001",
          summary: "Training Request",
          trainingProduct: "ASIP Designer Training",
          fields: { summary: "Training Request" },
        },
        mockConfig
      );
      expect(fromTopLevel.trainingProduct).toBe("ASIP Designer Training");

      const fromCustomField = mapJiraTicketToTicketData(
        {
          key: "TEST-3002",
          summary: "Training Request 2",
          fields: {
            summary: "Training Request 2",
            customfield_99999: { id: "99902", value: "Custom Training Course" },
          },
        },
        mockConfig
      );
      expect(fromCustomField.trainingProduct).toBe("Custom Training Course");
    });
  });
});
