import type { Sale } from "../data/demo";

export type ProductSalesMetric = {
  item: string;
  transactions: number;
  amount: number;
};
export type CommercialSalesMetric = {
  owner: string;
  transactions: number;
  revenue: number;
  products: ProductSalesMetric[];
  topProducts: ProductSalesMetric[];
  leastProducts: ProductSalesMetric[];
};

export function summarizeCommercialSales(
  input: Sale[],
): CommercialSalesMetric[] {
  const confirmed = input.filter((sale) => sale.status === "Confirmée");
  const owners = [...new Set(input.map((sale) => sale.owner))];
  return owners
    .map((owner) => {
      const ownerSales = confirmed.filter((sale) => sale.owner === owner);
      const productSales = ownerSales.filter((sale) => sale.kind === "Produit");
      const products = [...new Set(productSales.map((sale) => sale.item))]
        .map((item) => {
          const rows = productSales.filter((sale) => sale.item === item);
          return {
            item,
            transactions: rows.length,
            amount: rows.reduce((sum, sale) => sum + sale.amount, 0),
          };
        })
        .sort(
          (a, b) =>
            a.transactions - b.transactions ||
            a.item.localeCompare(b.item, "fr"),
        );
      const mostTransactions = Math.max(
        0,
        ...products.map((product) => product.transactions),
      );
      const leastTransactions = products.length
        ? Math.min(...products.map((product) => product.transactions))
        : 0;
      return {
        owner,
        transactions: ownerSales.length,
        revenue: ownerSales.reduce((sum, sale) => sum + sale.amount, 0),
        products,
        topProducts: products.filter(
          (product) => product.transactions === mostTransactions,
        ),
        leastProducts: products.filter(
          (product) => product.transactions === leastTransactions,
        ),
      };
    })
    .sort((a, b) => b.transactions - a.transactions || b.revenue - a.revenue);
}

export function summarizeProductSales(input: Sale[]): ProductSalesMetric[] {
  const confirmedProducts = input.filter(
    (sale) => sale.status === "Confirmée" && sale.kind === "Produit",
  );
  return [...new Set(confirmedProducts.map((sale) => sale.item))]
    .map((item) => {
      const rows = confirmedProducts.filter((sale) => sale.item === item);
      return {
        item,
        transactions: rows.length,
        amount: rows.reduce((sum, sale) => sum + sale.amount, 0),
      };
    })
    .sort((a, b) => b.transactions - a.transactions || b.amount - a.amount);
}
