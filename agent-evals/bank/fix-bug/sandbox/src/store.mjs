// dedupe should return the unique items in first-seen order.
export function dedupe(items) {
  return items.filter((item, i) => items.indexOf(item) !== i);
}
