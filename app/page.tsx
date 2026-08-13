import Link from 'next/link';

export default function Home() {
  return (
    <main>
      <h1>shop</h1>
      <p><Link href="/categories/wine">wine category</Link></p>
    </main>
  );
}
