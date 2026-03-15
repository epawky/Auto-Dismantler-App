// Find Mini manufacturer ID
const RAPIDAPI_KEY = "e2acd64cd5msh5eff07b1f6f7455p12f3f0jsnc7c0526dc447";

async function findMini() {
  for (let id = 1; id <= 500; id++) {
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
      if (data.manufacturerName && data.manufacturerName.toLowerCase().includes("mini")) {
        console.log(`Found Mini: ID ${id}`, data);
      }
      // Also print BMW since Mini is often under BMW
      if (data.manufacturerName && data.manufacturerName.toLowerCase().includes("bmw")) {
        console.log(`Found BMW: ID ${id}`, data);
      }
    } catch (e) {
      // skip
    }
    // Rate limit
    if (id % 50 === 0) {
      console.log(`Checked ${id} manufacturers...`);
      await new Promise(r => setTimeout(r, 500));
    }
  }
}

findMini().then(() => console.log("Done"));
