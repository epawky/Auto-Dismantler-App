// Find Mini manufacturer ID - check high IDs
const RAPIDAPI_KEY = "e2acd64cd5msh5eff07b1f6f7455p12f3f0jsnc7c0526dc447";

async function check(id) {
  try {
    const response = await fetch(
      `https://auto-parts-catalog.p.rapidapi.com/manufacturers/find-by-id/${id}`,
      {
        headers: {
          "x-rapidapi-host": "auto-parts-catalog.p.rapidapi.com",
          "x-rapidapi-key": RAPIDAPI_KEY,
        },
      }
    );
    const data = await response.json();
    if (data.manufacturerName) {
      const name = data.manufacturerName.toUpperCase();
      if (name.includes("MINI") || name === "MINI") {
        console.log(`\n*** MINI FOUND ***`);
        console.log(`ID: ${id}`, JSON.stringify(data, null, 2));
        return true;
      }
    }
  } catch (e) { }
  return false;
}

async function findMini() {
  // MINI as a brand is often in 5xxx or 7xxx range in TecDoc
  const ranges = [
    [5000, 5200],
    [7700, 8000],
    [300, 500],
  ];

  for (const [start, end] of ranges) {
    console.log(`Scanning range ${start}-${end}...`);
    for (let id = start; id <= end; id++) {
      const found = await check(id);
      if (found) return;
      if (id % 50 === 0) console.log(`  Checked ${id}...`);
      await new Promise(r => setTimeout(r, 50));
    }
  }
  console.log("Mini not found in scanned ranges.");
}

findMini().then(() => console.log("Done"));
