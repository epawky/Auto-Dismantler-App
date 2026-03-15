// Find Mini manufacturer ID - faster version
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
      const name = data.manufacturerName.toLowerCase();
      if (name.includes("mini") || name === "mini") {
        console.log(`MINI Found: ID ${id}`, data);
        return true;
      }
    }
  } catch (e) { }
  return false;
}

async function findMini() {
  // Check specific known IDs first
  const knownIds = [16, 71, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98, 99, 100, 147, 148, 149, 150, 151, 152, 153, 154, 155, 156, 157, 158, 159, 160, 161, 162, 163, 164, 165, 166, 167, 168, 169, 170, 171, 172, 173, 174, 175, 176, 177, 178, 179, 180, 181, 182, 183, 184, 185, 186, 187, 188, 189, 190, 191, 192, 193, 194, 195, 196, 197, 198, 199, 200];

  console.log("Checking specific IDs first...");
  for (const id of knownIds) {
    const found = await check(id);
    if (found) return;
    await new Promise(r => setTimeout(r, 100));
  }

  // Now scan broader range - Mini is often ID 192 or similar
  console.log("\nScanning broader range (50-300)...");
  for (let id = 50; id <= 300; id++) {
    if (knownIds.includes(id)) continue;
    const found = await check(id);
    if (found) return;
    if (id % 25 === 0) console.log(`Checked up to ${id}...`);
    await new Promise(r => setTimeout(r, 100));
  }

  console.log("Mini not found in range. Mini might be under BMW.");
}

findMini().then(() => console.log("Search complete"));
