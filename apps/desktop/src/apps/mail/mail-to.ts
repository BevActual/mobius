/** The names in a To or Cc field that are no address yet: "ruth" in "lee@example.com, ruth". A comma within quotes is the name's own. */
export const unaddressed = (field: string): string[] =>
  (field.match(/(?:"[^"]*"|[^,;"]|")+/g) ?? []).map((p) => p.trim()).filter((p) => p && !/[^\s<>"@]+@[^\s<>"@]+/.test(p.replace(/"[^"]*"\s*(?=<)/, '')));

export const notAddressed = (names: readonly string[]): string => `“${names[0]}” is not an email address.`;
