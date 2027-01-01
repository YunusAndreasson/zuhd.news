// Warm only the charts the reader reaches. On failure the next interaction retries.
export function whenVisible(targets: Element[], prepare: (target: Element) => Promise<unknown>) {
  const observer = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue
      observer.unobserve(target)
      void prepare(target).catch(() => {})
    }
  })
  for (const el of targets) observer.observe(el)
}
