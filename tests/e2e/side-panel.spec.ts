import { expect, test, type Page } from "@playwright/test";
import { createWorkspace, sidebar } from "./helpers";

const event = (content: string) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`;

/** A stand-in for OpenRouter that accepts one key and always gives the same reply. */
async function fakeOpenRouter(page: Page) {
  const asked: { messages: { role: string; content: string }[] }[] = [];
  await page.route("http://127.0.0.1:11434/**", (r) => r.abort());
  await page.route("https://openrouter.ai/api/v1/**", (r) => {
    const url = r.request().url();
    if (url.endsWith("/models")) return r.fulfill({ json: { data: [{ id: "openrouter/auto", name: "Auto Router" }] } });
    if (url.endsWith("/key")) return r.request().headers().authorization === "Bearer good" ? r.fulfill({ json: {} }) : r.fulfill({ status: 401, json: {} });
    asked.push(r.request().postDataJSON());
    return r.fulfill({ contentType: "text/event-stream", body: `${event("# Trip plan\n\n")}${event("Pack **light**.")}data: [DONE]\n\n` });
  });
  return asked;
}

test("connect an assistant, ask about the open page, and save the reply", async ({ page }) => {
  const asked = await fakeOpenRouter(page);
  await createWorkspace(page, "Chatty");
  await sidebar(page).getByText("Getting started").click();
  await page.keyboard.press("Control+j");
  const chat = page.getByRole("complementary", { name: "Chat" });
  await expect(chat.getByText("Who do you want to chat with?")).toBeVisible();

  await chat.getByRole("button", { name: /OpenRouter/ }).click();
  await chat.getByLabel("OpenRouter API key").fill("bad");
  await chat.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(chat.getByRole("alert")).toContainText("didn't accept your API key");
  await chat.getByLabel("OpenRouter API key").fill("good");
  await chat.getByRole("button", { name: "Connect", exact: true }).click();

  await expect(chat.getByText("Ask about “Getting started”")).toBeVisible();
  await chat.getByLabel("Message").fill("Plan a trip");
  await chat.getByLabel("Message").press("Enter");
  await expect(chat.getByText("Pack light.")).toBeVisible();
  expect(asked[0].messages.at(-1)!.content).toMatch(/<page title="Getting started">[\s\S]*Plan a trip$/);

  await chat.getByRole("button", { name: "Save as page" }).click();
  await expect(sidebar(page).getByText("Trip plan")).toBeVisible();

  // The conversation is still there after a restart, and the panel stays open.
  await page.reload();
  await page.getByRole("button", { name: "Chats" }).click();
  await page.getByRole("menuitem", { name: /Plan a trip/ }).click();
  await expect(chat.getByText("Pack light.")).toBeVisible();
});

test("play a Spotify link without connecting an account", async ({ page }) => {
  await page.route("https://open.spotify.com/**", (r) =>
    r.request().url().includes("oembed") ? r.fulfill({ json: { title: "Deep Focus" } }) : r.fulfill({ contentType: "text/html", body: "player" }),
  );
  await createWorkspace(page, "Musical");
  await sidebar(page).getByRole("button", { name: "Music", exact: true }).click();
  const music = page.getByRole("complementary", { name: "Music" });
  await music.getByLabel("Spotify link").fill("not a link");
  await music.getByRole("button", { name: "Play", exact: true }).click();
  await expect(music.getByRole("alert")).toContainText("isn't a Spotify link");
  await music.getByLabel("Spotify link").fill("https://open.spotify.com/playlist/37i9dQZF1DWZeKCadgRdKQ?si=1");
  await music.getByRole("button", { name: "Play", exact: true }).click();
  await expect(music.getByTitle("Spotify player: Deep Focus")).toHaveAttribute("src", /\/embed\/playlist\/37i9dQZF1DWZeKCadgRdKQ/);
  await expect(music.getByRole("list", { name: "Saved links" })).toContainText("Deep Focus");
});

test("pages and the panel make room for each other in a small window", async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 700 });
  await createWorkspace(page, "Compact");
  const pages = sidebar(page).getByRole("button", { name: "Pages", exact: true });
  await expect(pages).toHaveAttribute("aria-expanded", "true");
  await page.getByRole("button", { name: "Chat", exact: true }).click();
  await expect(pages).toHaveAttribute("aria-expanded", "false");
  await pages.click();
  await expect(page.getByRole("complementary", { name: "Chat" })).toHaveCount(0);
  await expect(sidebar(page).getByText("Getting started")).toBeVisible();

  // A page's details and the panel share the right side.
  await page.setViewportSize({ width: 1100, height: 700 });
  await sidebar(page).getByText("Getting started").click();
  await page.getByRole("button", { name: /^Details/ }).click();
  const details = page.getByRole("complementary", { name: "Page details" });
  await expect(details).toBeVisible();
  await page.getByRole("button", { name: "Chat", exact: true }).click();
  await expect(details).toHaveCount(0);
  await page.getByRole("button", { name: /^Details/ }).click();
  await expect(details).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Chat" })).toHaveCount(0);
});
