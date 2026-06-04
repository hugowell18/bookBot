import { loadConfig } from "../src/config.js";
import { EasyAppointmentsClient } from "../src/easyappointments-client.js";

const config = loadConfig();
const client = new EasyAppointmentsClient(config.easyAppointments);

const services = await client.getServices();
const providers = await client.getProviders();

console.log("Easy!Appointments API connected.");
console.log("");
console.log("Services:");
for (const service of services) {
  console.log(`- ${service.id}: ${service.name} (${service.duration || "no"} min)`);
}

console.log("");
console.log("Providers:");
for (const provider of providers) {
  const servicesText = provider.services.length ? provider.services.join(",") : "not exposed";
  console.log(`- ${provider.id}: ${provider.name} (services: ${servicesText})`);
}
