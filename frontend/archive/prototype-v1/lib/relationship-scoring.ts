import type {
  CustomerSignal,
  IdealCustomerProfile,
  Prospect,
} from "../data/relationship-demo";

export type MatchBreakdown = {
  sector: number;
  size: number;
  budget: number;
  needs: number;
  total: number;
};

const clamp = (value: number, min = 0, max = 100) =>
  Math.max(min, Math.min(max, Math.round(value)));

export function matchCustomerToProfile(
  customer: Pick<
    CustomerSignal,
    "sector" | "employees" | "estimatedBudget" | "needs"
  >,
  profile: IdealCustomerProfile,
): MatchBreakdown {
  const sector = profile.sectors.includes(customer.sector) ? 100 : 28;
  const insideSizeRange =
    customer.employees >= profile.minEmployees &&
    customer.employees <= profile.maxEmployees;
  const size = insideSizeRange
    ? 100
    : customer.employees < profile.minEmployees
      ? clamp(
          100 -
            ((profile.minEmployees - customer.employees) /
              profile.minEmployees) *
              75,
          25,
        )
      : clamp(
          100 -
            ((customer.employees - profile.maxEmployees) /
              profile.maxEmployees) *
              60,
          25,
        );
  const budget = clamp(
    (customer.estimatedBudget / Math.max(profile.minBudget, 1)) * 100,
    20,
  );
  const normalizedNeeds = customer.needs.toLocaleLowerCase("fr");
  const keywordHits = profile.keywords.filter((keyword) =>
    normalizedNeeds.includes(keyword.toLocaleLowerCase("fr")),
  ).length;
  const needs = keywordHits === 0 ? 35 : clamp(55 + keywordHits * 18);
  const total = clamp(sector * 0.35 + size * 0.2 + budget * 0.25 + needs * 0.2);
  return { sector, size, budget, needs, total };
}

export function scoreProspect(
  prospect: Prospect,
  profiles: IdealCustomerProfile[],
) {
  const profile = profiles.find(
    (item) => item.offerType === prospect.offerType,
  );
  const match = profile
    ? matchCustomerToProfile(
        {
          sector: prospect.sector,
          employees: prospect.employees,
          estimatedBudget: prospect.estimatedBudget,
          needs: `${prospect.expectedOffer} ${prospect.needSummary}`,
        },
        profile,
      )
    : { sector: 0, size: 0, budget: 0, needs: 0, total: 0 };
  const total = clamp(
    match.total * 0.4 +
      prospect.engagement * 0.25 +
      prospect.needIntensity * 0.2 +
      prospect.urgency * 0.15,
  );
  return { total, match };
}
