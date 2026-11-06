// Prints only one part of the page. The matching CSS lives in index.css (body.print-receipt / body.print-report).
export function printArea(kind) {
  const cls = `print-${kind}`
  document.body.classList.add(cls)
  const done = () => { document.body.classList.remove(cls); window.removeEventListener('afterprint', done) }
  window.addEventListener('afterprint', done)
  window.print()
  setTimeout(done, 60000)      // safety net for browsers that never fire "afterprint"
}
