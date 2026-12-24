const escape = (v) => v.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/** Fills the placeholders of ../legal.py. The "being completed" notice goes once none is left. */
export function fillLegal(html, values) {
  const filled = html.replace(/<mark data-fill="(\w+)">[^<]*<\/mark>/g, (mark, key) => (values[key]?.trim() ? escape(values[key].trim()) : mark));
  return filled.includes("<mark data-fill=") ? filled : filled.replace(/<p class="draft" data-pending>[^<]*<\/p>/, "");
}
