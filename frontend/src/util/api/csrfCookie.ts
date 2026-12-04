export function readCsrfCookie(cookieString: string): string | null {
  const name =
    import.meta.env?.VITE_SOCRATES_RUNTIME === 'vercel' ? '__Host-socrates-csrf' : 'csrf';
  return (
    cookieString
      .split(';')
      .map((value) => value.trim())
      .find((value) => value.startsWith(name + '='))
      ?.slice(name.length + 1) || null
  );
}
