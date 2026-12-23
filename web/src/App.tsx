import { useEffect, useMemo, useState } from "react";
import { CardPage } from "./components/CardPage.tsx";
import { Demo } from "./components/Demo.tsx";
import { Home, OpenStreet } from "./components/Home.tsx";
import { TillPage } from "./components/TillPage.tsx";
import type { Deployment } from "./lib/network.ts";
import { Stamps } from "./lib/stamps.ts";

export function App({ deployment }: { deployment: Deployment | null }) {
  const [hash, setHash] = useState(() => location.hash);
  useEffect(() => {
    const update = () => setHash(location.hash);
    addEventListener("hashchange", update);
    return () => removeEventListener("hashchange", update);
  }, []);
  const stamps = useMemo(() => (deployment ? new Stamps(deployment) : null), [deployment]);

  return (
    <>
      <header>
        <a className="brand" href="#/">Street Stamps</a>
        <nav>
          <a href="#/demo">Demo</a>
          <a href="#/open">Open a street</a>
        </nav>
        {deployment && <span className="badge">{deployment.label}, no real money</span>}
      </header>
      <main>
        {stamps ? <Page stamps={stamps} hash={hash} /> : <NotDeployed />}
      </main>
    </>
  );
}

function Page({ stamps, hash }: { stamps: Stamps; hash: string }) {
  const street = /^#\/street\/(\d{1,9})\/(till|card)$/.exec(hash);
  if (street) {
    const id = Number(street[1]);
    return street[2] === "till" ? <TillPage key={hash} stamps={stamps} id={id} /> : <CardPage key={hash} stamps={stamps} id={id} />;
  }
  if (hash === "#/demo") return <Demo stamps={stamps} />;
  if (hash === "#/open") return <OpenStreet stamps={stamps} />;
  return <Home />;
}

function NotDeployed() {
  return (
    <section className="narrow">
      <h1>No contract on this network yet</h1>
      <p>Run <code>npm run demo</code> to try everything on a private network on your own computer.</p>
    </section>
  );
}
