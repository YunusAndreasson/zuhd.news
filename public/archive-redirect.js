// What the 404 page does with a story's own address.
//
// An article is a page for a fortnight, and after that its address is a 404
// that is in someone's messages, a search result and the footnotes of another
// site. The story itself is still here, on the page of the day it was printed
// (`scripts/build/day-pages.js`), so this looks for it there and goes.
//
// A script and not a line of `_redirects`: a rule on `/a/*` would answer for
// the articles that do have a page as well.
(async () => {
  const [, slug, date] = location.pathname.match(/^\/[as]\/((\d{4}-\d{2}-\d{2})-[a-z0-9-]+)\/?$/) ?? [];
  if (!slug) return;
  const day = `/day/${date}`;
  const res = await fetch(day).catch(() => null);
  if (res?.ok && (await res.text()).includes(`id="${slug}"`)) location.replace(`${day}#${slug}`);
})();
