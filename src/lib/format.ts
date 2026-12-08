/** 12,345 style grouping that does not depend on the machine's locale. */
export function formatNaira(n: number): string {
  return '₦' + Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}
