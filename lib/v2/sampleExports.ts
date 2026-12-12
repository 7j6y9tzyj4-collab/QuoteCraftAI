// QuoteMaister 2.0 — sample store exports for the import preview (invented data, same shape as the real files).
// Home Depot: Purchase History export (comma, tax column). Lowe's: order export (comma, tax and order total).
// Menards: receipt list (semicolon, no tax column — the import adds the sales tax percentage).
export const SAMPLE_EXPORTS: { store: string; file: string; text: string }[] = [
  {
    store: "Home Depot", file: "HomeDepot_PurchaseHistory_Dec2026.csv",
    text: [
      "Purchase History,,,,,,,,",
      "Date,Store Number,Transaction ID,Job Name,SKU Number,SKU Description,Quantity,Pre-Tax Amount,Sales Tax,Payment Method",
      "11/28/2026,1923,HD-0612-4471,Reyes master bath,202536721,VersaBond thinset 50 lb,6,1520.00,155.80,VISA ending 4417",
      "11/28/2026,1923,HD-0612-4471,Reyes master bath,100318454,Durock cement board 3x5,12,152.75,15.57,VISA ending 4417",
      "12/08/2026,1923,HD-1207-5520,Brooks kitchen,100404312,Polyblend grout Delorean Gray,4,191.96,19.68,VISA ending 4417",
      "12/08/2026,1923,HD-1207-5520,Brooks kitchen,203660913,Tile spacers 1/8 in,2,36.18,3.67,VISA ending 4417",
      "12/09/2026,1923,HD-1209-6110,,100650211,Contractor trash bags,1,24.97,2.56,VISA ending 4417",
      "12/10/2026,1923,HD-1210-0042,Reyes master bath,204825381,Rock-On screws 1-1/4 in,-1,-44.42,-4.55,VISA ending 4417",
      "Total,,,,,,,,,",
    ].join("\n"),
  },
  {
    store: "Lowe's", file: "Lowes_orders.csv",
    text: [
      "Order Date,Order Number,Store,PO / Job Name,Item Description,Qty,Extended Price,Tax,Order Total",
      "10/13/2026,LW-55120,Park Ridge,Turner,Shiplap boards,1,1097.60,112.95,",
      "12/09/2026,LW-60331,Park Ridge,Turner basement,Basement trim kit,1,212.40,21.77,",
    ].join("\n"),
  },
  {
    store: "Menards", file: "Menards_receipts.csv",
    text: [
      "Date;Receipt #;Store;Description;Amount;Payment Method",
      "12/06/2026;MN-778104;Hodgkins;Drop cloths, painter's tape;63.18;**** 4417",
      "12/06/2026;MN-778104;Hodgkins;Sanding sponges;11.97;**** 4417",
    ].join("\n"),
  },
];
