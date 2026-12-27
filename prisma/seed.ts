import "dotenv/config";
import bcrypt from "bcryptjs";
import { AmbulanceType, PrismaClient, Priority } from "@prisma/client";

const prisma = new PrismaClient();
const rounds = Number(process.env.BCRYPT_SALT_ROUNDS ?? 10);

const EMERGENCY_TYPES: { name: string; defaultPriority: Priority; requiredAmbulanceType: AmbulanceType | null; requiredSpecialty: string | null }[] = [
  { name: "Cardiac arrest / chest pain", defaultPriority: "CRITICAL", requiredAmbulanceType: "ALS", requiredSpecialty: "cardiac" },
  { name: "Breathing problem", defaultPriority: "CRITICAL", requiredAmbulanceType: "ALS", requiredSpecialty: null },
  { name: "Severe bleeding", defaultPriority: "CRITICAL", requiredAmbulanceType: "ALS", requiredSpecialty: "trauma" },
  { name: "Road accident", defaultPriority: "HIGH", requiredAmbulanceType: "ALS", requiredSpecialty: "trauma" },
  { name: "Stroke symptoms", defaultPriority: "HIGH", requiredAmbulanceType: "ALS", requiredSpecialty: null },
  { name: "Burns", defaultPriority: "HIGH", requiredAmbulanceType: "BLS", requiredSpecialty: "burn" },
  { name: "Pregnancy / labour", defaultPriority: "MEDIUM", requiredAmbulanceType: "BLS", requiredSpecialty: "maternity" },
  { name: "Fracture / injury", defaultPriority: "MEDIUM", requiredAmbulanceType: "BLS", requiredSpecialty: "trauma" },
  { name: "Newborn emergency", defaultPriority: "HIGH", requiredAmbulanceType: "NEONATAL", requiredSpecialty: "pediatric" },
  { name: "Non-emergency transfer", defaultPriority: "LOW", requiredAmbulanceType: null, requiredSpecialty: null },
];

async function seedAdmin() {
  const email = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!email || !password) throw new Error("Set SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD (no default admin password is ever created).");
  if (password.length < 8) throw new Error("SEED_ADMIN_PASSWORD must be at least 8 characters");
  const passwordHash = await bcrypt.hash(password, rounds);
  // Existing admin: keep the password, just make sure the role/status are right.
  await prisma.user.upsert({
    where: { email },
    create: { name: "System Admin", email, passwordHash, role: "ADMIN" },
    update: { role: "ADMIN", status: "ACTIVE" },
  });
  console.log(`admin ready: ${email}`);
}

async function seedTypes() {
  for (const t of EMERGENCY_TYPES) {
    await prisma.emergencyType.upsert({ where: { name: t.name }, create: t, update: {} }); // never overwrite admin edits
  }
  console.log(`emergency types ready: ${EMERGENCY_TYPES.length}`);
}

/** Optional demo fleet in Chattogram so the API can be exercised end to end. */
async function seedDemo() {
  const password = process.env.SEED_DEMO_PASSWORD;
  if (!password) return console.log("demo data skipped (SEED_DEMO_PASSWORD not set)");
  const passwordHash = await bcrypt.hash(password, rounds);

  const station = await prisma.station.upsert({
    where: { name: "Chattogram Central Station" },
    create: { name: "Chattogram Central Station", latitude: 22.3569, longitude: 91.7832, zone: "Central" },
    update: {},
  });
  await prisma.user.upsert({
    where: { email: "dispatcher@demo.local" },
    create: { name: "Demo Dispatcher", email: "dispatcher@demo.local", phone: "01711000001", passwordHash, role: "DISPATCHER" },
    update: {},
  });
  const fleet: { plate: string; type: AmbulanceType; email: string; name: string; phone: string; licence: string; lat: number; lng: number }[] = [
    { plate: "CTG-ALS-101", type: "ALS", email: "driver1@demo.local", name: "Demo Driver One", phone: "01711000002", licence: "DL-DEMO-0001", lat: 22.3475, lng: 91.8123 },
    { plate: "CTG-BLS-202", type: "BLS", email: "driver2@demo.local", name: "Demo Driver Two", phone: "01711000003", licence: "DL-DEMO-0002", lat: 22.3384, lng: 91.8317 },
  ];
  for (const f of fleet) {
    const ambulance = await prisma.ambulance.upsert({
      where: { plateNumber: f.plate },
      create: { plateNumber: f.plate, type: f.type, stationId: station.id, status: "AVAILABLE", lastLat: f.lat, lastLng: f.lng, lastLocationAt: new Date() },
      update: {},
    });
    await prisma.driver.upsert({
      where: { licenseNo: f.licence },
      create: { licenseNo: f.licence, ambulance: { connect: { id: ambulance.id } }, user: { create: { name: f.name, email: f.email, phone: f.phone, passwordHash, role: "DRIVER" } } },
      update: {},
    });
  }
  const hospitalEmail = "hospital@demo.local";
  if (!(await prisma.user.findUnique({ where: { email: hospitalEmail }, select: { id: true } }))) {
    await prisma.hospital.create({
      data: {
        name: "Demo General Hospital", address: "Panchlaish, Chattogram", phone: "01711000004", latitude: 22.3633, longitude: 91.8312,
        availableBeds: 20, icuBeds: 4, emergencyBays: 6, specialties: ["trauma", "cardiac", "maternity"], isVerified: true,
        user: { create: { name: "Demo Hospital Staff", email: hospitalEmail, passwordHash, role: "HOSPITAL" } },
      },
    });
  }
  console.log("demo data ready: dispatcher@demo.local, driver1@demo.local, driver2@demo.local, hospital@demo.local");
}

seedAdmin()
  .then(seedTypes)
  .then(seedDemo)
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
