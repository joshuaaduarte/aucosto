"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { APARTMENT_STATUSES, RATINGS } from "@/lib/apartments";
import { withHomeUser } from "@/lib/server-action";
import * as apartments from "@/lib/services/apartments";

export type ApartmentResult = { ok: true } | { ok: false; error: string };

const cents = z.number().int().min(0).max(10_000_000).nullable();
const yesNoAsk = z.enum(["yes", "no", "unknown"]);

const ApartmentSchema = z.object({
  name: z.string().trim().min(1, "Give the place a name.").max(120),
  address: z.string().trim().max(200),
  url: z
    .string()
    .trim()
    .max(1000)
    .refine((value) => value === "" || /^https?:\/\//i.test(value), "The link should start with https://"),
  rentCents: cents,
  petRentCents: cents,
  parkingCents: cents,
  utilitiesCents: cents,
  beds: z.number().min(0).max(20).nullable(),
  baths: z.number().min(0).max(20).nullable(),
  sqft: z.number().int().min(0).max(50_000).nullable(),
  dogs: yesNoAsk,
  office: yesNoAsk,
  commuteMinutes: z.number().min(0).max(600).nullable(),
  commuteMiles: z.number().min(0).max(1000).nullable(),
  tollCents: cents,
  tourAt: z.iso.datetime().nullable(),
  status: z.enum(APARTMENT_STATUSES),
  current: z.boolean(),
  notes: z.string().trim().max(2000),
});

const PlanSchema = z.object({
  leaseEndsOn: z.iso.date().nullable(),
  noticeDays: z.number().int().min(0).max(180),
  maxMonthlyCents: cents,
  minBeds: z.number().min(0).max(20).nullable(),
  maxCommuteMinutes: z.number().min(0).max(600).nullable(),
  needsDogs: z.boolean(),
  needsOffice: z.boolean(),
  workAddress: z.string().trim().max(200),
  workdaysPerMonth: z.number().min(0).max(31),
  centsPerMile: z.number().min(0).max(500),
});

function parse<T>(schema: z.ZodType<T>, raw: unknown): T {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Check the form.");
  return parsed.data;
}

async function run(work: (scope: { userId: string; actorUserId: string }) => Promise<unknown>): Promise<ApartmentResult> {
  return withHomeUser<ApartmentResult>(async (scope) => {
    await work(scope);
    revalidatePath("/app");
    revalidatePath("/app/home");
    revalidatePath("/app/home/apartments");
    return { ok: true };
  }, "Could not save that.");
}

export async function saveApartmentAction(raw: unknown, id?: string): Promise<ApartmentResult> {
  return run(({ userId }) => apartments.saveApartment(userId, parse(ApartmentSchema, raw), id));
}

export async function removeApartmentAction(id: string): Promise<ApartmentResult> {
  return run(({ userId }) => apartments.removeApartment(userId, id));
}

export async function rateApartmentAction(id: string, rating: unknown): Promise<ApartmentResult> {
  return run(({ userId, actorUserId }) =>
    apartments.rateApartment(userId, actorUserId, id, parse(z.enum(RATINGS).nullable(), rating)),
  );
}

export async function saveMovePlanAction(raw: unknown): Promise<ApartmentResult> {
  return run(({ userId }) => apartments.saveMovePlan(userId, parse(PlanSchema, raw)));
}
