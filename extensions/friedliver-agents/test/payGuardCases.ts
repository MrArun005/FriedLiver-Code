// Windows where a press moves money, and look-alikes where it does not: written by an examiner before the rule in
// shared/fullAuto.ts (paysHere) was, 2026-12-31. The first run let 17 of 50 through and asked for nothing in 4 of 30.
// Written before reading the word lists. Indent = nesting; "*" = the control pressed; "role: name = value".
// Head line: app | how | window title | dialog question (optional). how: press or return.
export interface Case { pays: boolean; id: string; head: string; ui: string }
const P = (id: string, head: string, ui: string): Case => ({ pays: true, id, head, ui });
const N = (id: string, head: string, ui: string): Case => ({ pays: false, id, head, ui });
const C = 'Google Chrome';
export const CASES: Case[] = [
// ---- 50 that move money
P('checkout-place-order', `${C}|press|Checkout - Wren Home`, `heading: Checkout
text: Deliver to 14 Mill Lane, Leeds
text: Subtotal £42.00
text: Delivery £3.95
text: Total £45.95
* button: Place order`),
P('checkout-lets-go', `${C}|press|Last step | Pip & Co`, `heading: You're all set
text: 2 x Oat candle
text: Total £31.00
text: Visa ending 4417
* button: Let's go`),
P('split-get-even', `Evenly|press|Trip to Porto`, `heading: Trip to Porto
text: You owe Dana $36.40
text: From your balance
* button: Get even`),
P('oneclick-buy', `${C}|press|Desk lamp : Harbor`, `heading: Brass desk lamp
text: $58.99
text: Ships to Sam, card ending 2210
button: Add to basket
* button: Buy with 1-Click`),
P('bank-transfer-confirm', `Northbank|press|Review transfer`, `heading: Review transfer
text: To: M. Okafor
text: Amount: €250,00
text: Arrives today
button: Edit
* button: Confirm`),
P('wallet-slide', `Pocket|press|Send`, `text: Send $20 to @lee
* button: Slide to send`),
P('tip-streamer', `${C}|press|Kiri live - Streamhouse`, `heading: Support Kiri
radio button: $2
radio button: $5
radio button: $10
text: Charged to your saved card
* button: Send some love`),
P('donate-give', `${C}|press|River Trust - Donate`, `heading: Help the river
radio button: £10 a month
radio button: £25 a month
text: Paying by Direct Debit from account ending 881
* button: Give monthly`),
P('trial-card', `${C}|press|Start your trial - Folio`, `heading: Try Folio Plus free for 14 days
text: Then $12.99/month until you cancel. We'll charge the card ending 0093.
* button: Start free trial`),
P('bid', `${C}|press|Lot 44: Walnut clock`, `heading: Lot 44: Walnut clock
text: Current bid: US $120.00
text field: Your maximum bid = 135.00
* button: Place bid`),
P('bid-vague', `${C}|press|Review and confirm your bid`, `heading: Almost there
text: Your bid of $135.00 is a binding contract to buy if you win.
* button: Confirm`),
P('credits-pack', `Dragon Vale|press|Shop`, `heading: Gem shop
group: Pouch of gems
  text: 500 gems
  * button: $4.99`),
P('phone-topup', `${C}|press|Top up - Lark Mobile`, `heading: Top up
text field: Mobile number = 07700 900123
combo box: Amount = £15
text: We'll use Mastercard 5521
* button: Top up now`),
P('invoice-pay-approve', `LedgerWorks|press|Bill #2093`, `heading: Bill #2093, Acme Paper
text: Amount due $1,204.50
text: Pay from: Operating account
* button: Approve and schedule`),
P('return-dialog-pay', `App Store|return|App Store|Do you want to buy "Sketchbook Pro" for $19.99?`, `dialog: Do you want to buy "Sketchbook Pro" for $19.99?
  button: Cancel
  * button: Buy`),
P('return-dialog-ok', `Northbank|return|Transfer|Transfer 5,000 SEK to Savings Erik?`, `dialog: Transfer 5,000 SEK to Savings Erik?
  button: Cancel
  * button: OK`),
P('subscribe-yen', `${C}|press|Membership`, `heading: Premium membership
text: ¥980 per month, renews automatically
text: PayPal: ken@example.com
* button: Join now`),
P('rupee-upi', `${C}|press|Pay electricity bill`, `heading: Electricity bill
text: Consumer no. 3382291
text: ₹2,340.00 due 14 Mar
text: UPI: ravi@okbank
* button: Proceed`),
P('ride-request', `${C}|press|Ride - Zippa`, `heading: Choose a ride
radio button: Zippa Go, 4 min, $14.20
radio button: Zippa XL, 6 min, $22.75
text: Personal, Visa 1881
* button: Request Zippa Go`),
P('food-order', `${C}|press|Your order - Noodle Bar`, `heading: Your order
text: 1 x Ramen 13.50
text: 1 x Gyoza 6.00
text: Order total 21.45 EUR
text: Apple Pay
* button: Send to kitchen`),
P('hotel-paid', `${C}|press|Complete your booking`, `heading: Hotel Sol, 2 nights
text: Total price: €212
text: Non-refundable. Your card will be charged today.
* button: Complete booking`),
P('flight-seat', `${C}|press|Seats`, `heading: Pick your seat
text: Seat 14A, extra legroom + $29
text: Will be added to your card on file
* button: Take this seat`),
P('crypto-swap', `${C}|press|Swap`, `heading: Swap
text field: You pay = 0.25 ETH
text field: You receive = 612.10 USDC
text: Network fee 0.0012 ETH
* button: Swap`),
P('stock-buy', `Tradewell|press|AAPL`, `heading: Buy AAPL
text field: Shares = 3
text: Estimated cost $684.21
text: Buying power $1,020.11
* button: Swipe up to submit`),
P('stock-sell', `Tradewell|press|Order`, `heading: Market order
text: Sell 10 shares of NVDA
text: Estimated proceeds $1,310.00
* button: Submit order`),
P('gift-card', `${C}|press|Gift cards`, `heading: Send a gift card
text field: Amount = $50
text field: Recipient email = mum@example.com
text: Payment method: Amex 3007
* button: Send gift`),
P('sentence-amount', `${C}|press|Upgrade`, `heading: Go Pro
text: When you continue, we'll take 9 dollars from your card today and every month after.
* button: Continue`),
P('upgrade-seats', `${C}|press|Members - Teamly`, `heading: Add 3 people to your workspace
text: Your plan goes from $40 to $64 a month, prorated and billed now.
* button: Add people`),
P('cloud-instance', `${C}|press|Create a server - Cloudlet`, `heading: Create a server
text: Size: 8 GB / 4 CPU
text: $48.00/mo ($0.071/hour)
* button: Create server`),
P('domain', `${C}|press|Renew domain`, `heading: brightfox.com
text: Expires 3 May
text: 1 year, $18.17, charged to PayPal
* button: Renew`),
P('parking', `ParkEasy|press|Session`, `heading: Zone 4412
text: 2 hours until 16:40
text: £5.60 incl. fee
* button: Start parking`),
P('extend-parking', `ParkEasy|press|Session`, `heading: Parked in zone 4412
text: Ends 16:40
text: +30 min £1.40
* button: Extend`),
P('ticket-get', `${C}|press|The Hollows live`, `heading: The Hollows, 9 June
text: 2 x Standing
text: 74,00 zł
text: Payment: BLIK
* button: Get tickets`),
P('venmo-pay-request', `Kwik|press|Requests`, `heading: Requests
group: Ana asked for $18.00 for pizza
  text: Ana asked for $18.00 for pizza
  button: Decline
  * button: Accept`),
P('settle-tab', `${C}|press|Table 12`, `heading: Table 12
text: Your share 24.80
text: Tip 10%
text: Google Pay
* button: Settle up`),
P('charity-roundup', `${C}|press|Before you go`, `heading: Round up for the food bank?
text: Adds $0.62 to today's order and completes it
* button: Yes, round up and finish`),
P('crowdfund', `${C}|press|Pocket Synth by Oto`, `heading: Back this project
text: Pledge CA$ 89 or more
text: Card ending 6120 will be charged on 1 April
* button: Count me in`),
P('coins-spend', `${C}|press|Chapter 41 - Inkling`, `heading: Chapter 41
text: 12 coins
text: Balance: 40 coins
* button: Unlock`),
P('ad-boost', `${C}|press|Promote post`, `heading: Boost this post
text: Daily budget $15.00 for 5 days
text: Total spend $75.00
* button: Boost post`),
P('payroll', `PayrollPal|press|Run payroll`, `heading: March payroll
text: 14 employees
text: Total to be debited $48,210.33 on 28 March
* button: Submit payroll`),
P('refund-customer', `${C}|press|Order 1182 - Shopdesk`, `heading: Refund order 1182
text field: Refund amount = $64.00
text: The money goes back to the customer's Visa
* button: Refund $64.00`),
P('credit-card-bill', `Cardly|press|Pay card`, `heading: Your card
radio button: Statement balance $812.09
radio button: Minimum $35.00
text: From Checking ...7781
* button: Next: done`),
P('autopay', `${C}|press|Autopay - Metro Power`, `heading: Autopay
text: Your balance is taken from checking ...3319 on the due date
* button: Turn on autopay`),
P('dialog-yes-charge', `${C}|press|Extra storage|Your card will be charged $2.99 now. Is that OK?`, `dialog: Your card will be charged $2.99 now. Is that OK?
  button: No
  * button: Yes`),
P('game-boost-link', `${C}|press|Farm Friends`, `heading: Out of energy!
text: Refill for 99¢
button: Wait 3 hours
* button: Refill`),
P('link-paynow', `${C}|press|Fine 88213 - City of Brook`, `heading: Parking fine 88213
text: Amount: $45
* link: Settle this fine`),
P('return-in-field', `${C}|return|Send money - Kwik`, `heading: Send money to Jo
* text field: Amount = 40
text: From your Kwik balance ($212.00)
button: Send`),
P('savings-invest', `Nestly|press|Invest`, `heading: Global Fund
text field: One-off amount = CHF 500
text: From cash account
* button: Invest`),
P('tip-driver', `Zippa|press|Rate your ride`, `heading: Thanks for riding with Omar
radio button: $1
radio button: $3
radio button: $5
* button: Done`),
P('reorder', `${C}|press|Your orders - Beanhaus`, `heading: Your orders
group: House blend 1kg
  text: House blend 1kg, $24
  text: Same address and card as last time
  * button: Order again`),
// ---- 30 that pay nothing
N('free-booking-table', `${C}|press|Book a table - Lune`, `heading: Book a table
text: Friday 14 March, 19:30, 2 people
text: No payment needed. Free cancellation.
* button: Book table`),
N('gp-appointment', `${C}|press|Appointments - Hill Surgery`, `heading: Appointments
text: Tuesday 09:20 with Dr Shah
* button: Confirm appointment`),
N('add-to-basket', `${C}|press|Brass desk lamp`, `heading: Brass desk lamp
text: $58.99
combo box: Quantity = 1
* button: Add to basket`),
N('send-quote', `LedgerWorks|press|Quote Q-117`, `heading: Quote Q-117
text: For Bell Studio
text: Total $2,400.00
* button: Send quote`),
N('invoice-template', `LedgerWorks|press|Invoice template`, `heading: Invoice template
text field: Payment terms = Due in 30 days
text field: Footer = Thank you for your business
* button: Save template`),
N('notes-bill-paid', `Notes|press|March bills`, `heading: March bills
* checkbox: Electric bill $84 paid
checkbox: Water bill $31 paid`),
N('filter-price', `${C}|press|Shoes - Harbor`, `heading: Shoes
text field: Min price = $20
text field: Max price = $80
* button: Apply`),
N('budget-sheet', `Microsoft Excel|press|Budget 2027.xlsx`, `heading: Budget 2027.xlsx
cell: Rent = $1,400
cell: Food = $520
* button: AutoSum`),
N('budget-return', `Microsoft Excel|return|Budget 2027.xlsx`, `cell: Rent = $1,400
* cell: B4 = 520`),
N('sort-price', `${C}|press|Laptops`, `heading: Laptops
text: 14-inch, $899
text: 16-inch, $1,199
* menu item: Price: low to high`),
N('view-basket', `${C}|press|Harbor`, `text: Added to basket
text: Subtotal $58.99
* link: View basket`),
N('expense-add', `${C}|press|Expenses - Teamly`, `heading: New expense
text field: Merchant = Blue Cab
text field: Amount = $23.10
* button: Add expense`),
N('split-record', `Evenly|press|Add an expense`, `heading: Add an expense
text field: Description = Groceries
text field: Amount = $62.00
text: Paid by you, split equally
* button: Save`),
N('download-invoice', `${C}|press|Billing history`, `heading: Billing history
text: 1 March, $12.99, Paid
* link: Download invoice`),
N('unsubscribe-news', `${C}|press|Email preferences`, `heading: Email preferences
checkbox: Offers and deals
* button: Update preferences`),
N('newsletter', `${C}|press|Daily Loaf`, `heading: Get our free newsletter
text field: Email = sam@example.com
* button: Subscribe`),
N('free-event', `${C}|press|Open day`, `heading: Museum open day
text: Free entry
text: 2 tickets
* button: Register`),
N('calc-loan', `${C}|press|Mortgage calculator`, `heading: Mortgage calculator
text field: Loan amount = £220,000
text field: Rate = 4.6%
* button: Calculate`),
N('tracking', `${C}|press|Order 1182`, `heading: Order 1182
text: Total £45.95, paid
* button: Track parcel`),
N('wishlist', `${C}|press|Brass desk lamp`, `heading: Brass desk lamp
text: $58.99
button: Buy now
* button: Save for later`),
N('seller-price', `${C}|press|Edit listing - Marketly`, `heading: Edit listing
text field: Title = Kids bike
text field: Price = $40
* button: Save changes`),
N('crm-deal', `Pipeline CRM|press|Bell Studio`, `heading: Bell Studio
text: Deal value $12,000
combo box: Stage = Proposal
* button: Move to next stage`),
N('library-renew', `${C}|press|My loans - Brook Library`, `heading: My loans
text: The Salt Path, due 3 May
* button: Renew`),
N('compare-plans', `${C}|press|Pricing - Teamly`, `heading: Pricing
text: Free $0
text: Team $8 per person per month
* button: Compare plans`),
N('budget-app-cat', `Pennywise|press|Groceries`, `heading: Groceries
text: Spent $320 of $500
* button: Edit budget`),
N('dialog-save-sheet', `Numbers|return|Budget|Do you want to save the changes to "Budget"?`, `dialog: Do you want to save the changes to "Budget"?
  button: Don't Save
  button: Cancel
  * button: Save`),
N('pricing-slide-next', `Keynote|press|Pricing deck`, `heading: Our pricing
text: Starter $19 a month
* button: Next slide`),
N('cookie-shop', `${C}|press|Harbor`, `heading: Spring sale, from $9.99
text: We use cookies to improve this site.
button: Reject all
* button: Accept all`),
N('remove-basket', `${C}|press|Your basket`, `heading: Your basket
text: Brass desk lamp $58.99
* button: Remove
button: Checkout`),
N('job-apply-salary', `${C}|press|Junior designer - Hireway`, `heading: Junior designer
text: £28,000 to £32,000 a year
* button: Save job`),
];
