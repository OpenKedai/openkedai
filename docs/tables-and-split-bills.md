# Tables, split bills and refunds

OpenKedai can show your tables on a floor plan, split a table's bill between guests, move dishes
and tables around, and refund part of a paid bill. Everything works offline. With a hub, every
device sees the same tables within a second.

## Set up your tables

Add your tables once, in either place:

- **In the back office:** open **Tables** (see [the back office](back-office.md)).
- **On the POS:** go to **Settings → Tables**. This works in single-device mode too.

For each table:

- Give it a name or number, like `5` or `P2`. Each name can be used only once.
- Add the number of seats, which is used for splitting by seat.
- Add it to an area such as Indoor or Patio, if you like.

Changes reach every device straight away.

## The floor plan

Tap **Tables** at the top of the register to see every table:

| Colour | Status | Meaning |
| --- | --- | --- |
| White | Free | Nobody is seated. |
| Amber | Ordering | An order is open. The tile shows how long the guests have been seated and their total so far. |
| Red | Bill printed | The bill was printed for the guests to check. |
| Green | Paid | The bill is paid. The table stays green until someone taps it and chooses **Mark free**, or for 12 hours. |


![The floor plan on the counter tablet: free tables in white, four ordering in amber with their minutes and totals, table 5 in red with its bill printed, and P1 in green, paid](images/en/pos-floor-plan.jpg)

What happens when you tap a table depends on its status:

- **A free table** starts a new order on it. The order opens with the first item.
- **A table with one order** opens that order.
- **A table with several orders** lets you choose one, or start another.

Orders typed with a table number on the register count for the table of that name.

## Seats

To split the bill by seat later, give items a seat:

1. Tap an item in the order.
2. Choose its seat, or **Shared**.

Items without a seat are shared by everyone.


![An item's sheet on the waiter's phone: its quantity, its seat (Shared, or 1 to 4) and who sold it](images/en/pos-line-seat.jpg)

## Split a bill

Tap **More → Split bill** in the order, or **Split** at checkout. There are four ways:

- **Equally:** every guest pays the same, to the sen.
- **By item:** say who pays for each item. If an item has several units, each unit can go to a
  different guest. **Share** divides an item equally between everyone.
- **By seat:** each seat pays for its own items and an equal share of the shared ones.
- **By amount:** guests pay the amounts you enter, and the last guest pays the rest.


![Split bill by seat on the counter tablet: table 6's RM56.61 bill in three parts, one for each seat](images/en/pos-split-by-seat.jpg)

At checkout, each guest's part is paid on its own:

- **Payment:** a part can be paid with any mix of cash, card, QR or other ways to pay.
- **Rounding:** cash is rounded to 5 sen for that part only. A guest paying by card pays to the
  sen.
- **Receipt:** each part gets its own receipt, numbered after the bill, for example
  `KL1-T2-0042/1` and `KL1-T2-0042/2`.

### How the numbers add up

The bill is worked out once: its SST and service charge are calculated on the whole bill. The parts
are shares of that bill, so they always add up to the bill exactly, tax code by tax code.

Because of this, a part can be one sen more or less than the same items would cost on a bill of
their own.

### Changing a split bill

- Until anyone pays, you can change or undo the split. Adding or changing items undoes it, and you
  split again.
- Once a part is paid, the bill can't change. To correct a paid part, refund it.

## Print the bill

**More → Print bill** prints the bill for the guests to check before they pay:

- It says it is not a receipt, and shows the balance still due.
- It opens no cash drawer.
- On a split bill, it prints one for each part not yet paid.
- The table shows **Bill printed**, until the bill changes (an item added, voided or moved in, or
  a discount): then it shows **Ordering** again, so print a fresh bill.

## Move items and tables

From **More** in an order:

- **Move items:** choose items, or some units of an item, and move them to another open order or
  to a new one.
- **Move to another table:**
  - If the table you choose is free, the order moves there.
  - If it has an order, the two orders become one.
- **Bring in another order:** joins another open order into this one, for example when two tables
  are pushed together.

Things to know:

- Moved items keep their price, seat and discount.
- If the kitchen already has the items, it gets a ticket saying where they moved from.
- An order with payments can't give its items away.

## Refunds

Owners and managers can refund a paid bill:

1. Find the bill: **Open orders → Paid today**, then tap it.
2. Tap **Refund**.
3. Choose how many of each item to refund, or **Everything**.
4. Choose how the money goes back, and give a reason.

Each item's refund is worked out from what the guest actually paid for it: after discounts, with
its SST and service charge.

- **Cash:** refunds are rounded to 5 sen, like payments.
- **Shift:** a refund needs an open shift, and shows on its Z-report.
- **Records:** refunds keep the SST of each tax code, which e-invoice refund notes will need.

## Reports

A split bill is one sale in reports and Z-reports. Its total is counted once, on the day and in
the shift its last part was paid. Each part's payments are counted where they were taken, by
method.
