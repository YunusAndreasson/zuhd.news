// `Any day at random`, on /explore: the link given a day to go to.
//
// Chosen when the page opens and not when it is clicked, so the address is a
// real one: it can be opened in a new tab, it shows in the status bar, and the
// browser has it ready by the time the pointer lands. Without this the link
// goes to the calendar, where the reader picks.

export function mount(link: HTMLAnchorElement): void {
  const days = [...document.querySelectorAll<HTMLAnchorElement>('.calendar a')]
  const pick = () => {
    const day = days[Math.floor(Math.random() * days.length)]
    if (day) link.href = day.href
  }
  pick()
  // Back from one day, the link is for another.
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) pick()
  })
}
