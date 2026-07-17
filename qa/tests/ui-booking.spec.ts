import { test, expect } from "@playwright/test";
import { resetSeat } from "./helpers/db";

// UI end-to-end happy path, driven through the web frontend (port 3000):
// search -> open a flight -> pick an available seat -> fill passenger form
// -> submit -> confirmation shows a booking_id and the charged amount.
//
// This exercises the browser -> web (Next.js route handler proxy at
// /api/book) -> booking-service -> flights-service/payments-service path.
// It is a single, non-concurrent booking, so it is expected to PASS even
// against the seeded pre-fix booking-service (the race only manifests under
// concurrent requests for the same seat — see qa/tests/double-booking.spec.ts).
//
// Unlike the other specs in this directory, this test drives a real browser
// page rather than the `request` fixture, so it overrides `baseURL` (which
// qa/playwright.config.ts points at booking-service) to the web app's origin.
const WEB_URL = process.env.WEB_URL || "http://localhost:3000";

const FLIGHT_ID = "AK6023-20260801";
const SEAT_NO = "7A";
const ROUTE = "KUL-DPS";

test.use({ baseURL: WEB_URL });

test("search, pick a seat, book, and see a confirmation", async ({ page }) => {
  await resetSeat(FLIGHT_ID, SEAT_NO);

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Search flights" })).toBeVisible();

  // Search by route.
  await page.getByLabel("Route (e.g. KUL-DPS)").fill(ROUTE);
  await page.getByRole("button", { name: "Search" }).click();

  // Open the target flight from the results list.
  const flightCard = page.locator(".flight-card", { hasText: "AK6023" });
  await expect(flightCard).toBeVisible();
  await flightCard.click();

  await expect(page).toHaveURL(new RegExp(`/flights/${FLIGHT_ID}$`));
  await expect(page.getByRole("heading", { name: "Choose your seat" })).toBeVisible();

  // The seat map/booking form is a client component; wait for it to report
  // hydration complete before interacting, otherwise a click can land on
  // server-rendered (but not-yet-interactive) markup and silently no-op.
  await expect(page.getByTestId("booking-experience")).toHaveAttribute(
    "data-hydrated",
    "true"
  );

  // Select the known-available seat.
  const seatBtn = page.getByTestId(`seat-${SEAT_NO}`);
  await expect(seatBtn).toBeVisible();
  await expect(seatBtn).toBeEnabled();
  await seatBtn.click();
  await expect(seatBtn).toHaveClass(/selected/);

  // Fill the passenger form.
  await page.getByLabel("Full name").fill("Playwright UI Passenger");
  await page.getByLabel("Email").fill("ui.passenger@example.com");
  await page.getByLabel("Fare type").selectOption("economy");

  await page.getByRole("button", { name: "Confirm & pay" }).click();

  // Confirmation: booking_id + charged amount must be present.
  const confirmation = page.getByTestId("booking-confirmation");
  await expect(confirmation).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole("heading", { name: "Booking confirmed" })).toBeVisible();

  const bookingId = await page.getByTestId("booking-id").textContent();
  expect(bookingId, "booking_id should be a non-empty UUID-like string").toMatch(
    /^[0-9a-f-]{10,}$/i
  );

  await expect(page.getByTestId("booking-seat")).toHaveText(SEAT_NO);

  const amountText = await page.getByTestId("booking-amount").textContent();
  expect(amountText).toMatch(/MYR\s+\d+\.\d{2}/);

  await expect(page.getByTestId("payment-status")).toHaveText(/charged/i);
});
