# User guide

A short, task-oriented guide for each role. Button and tab names match the app. For what each role can see, see the access table in [ARCHITECTURE.md](ARCHITECTURE.md#roles-and-access).

## Signing in

1. Open the app and choose a tab:
   - **Email**: email address and password.
   - **Staff**: Employee ID and a 4-digit PIN.
2. Pick your **Location**. You can only sign in to locations an admin has assigned to you.
3. You land on the Dashboard. The sidebar shows only the pages your role can use. You can switch location from the header.

New employees receive an invite email with a link to set their PIN. The link is valid for 7 days. If it expired, ask an admin to use **Resend Invite**.

## Floor manager

### Create a quote

1. Go to **Floor** and click **New Quote**.
2. Search for the customer, or click **Add New Customer**.
3. Enter the **customer's reason for today's visit** (required).
4. Choose **Agree** or **Disagree** for Full Diagnostic Service.
5. Have the customer sign the disclaimer, then click **Create Quote**.

VIP and loyalty discounts the customer qualifies for are applied automatically.

### Build and price the quote

1. On the quote page, click **Add Job** to open the quote generator and add lines (rim repairs, welding, powder coat, brakes, tires and other services). Prices come from the catalog.
2. Lines the customer declines can be marked as excluded. They stay on the quote for the record but are not billed.
3. To give a percentage discount, enter it on the quote. A floor manager's discount is sent to an admin for approval ("Discount request sent for admin approval") and applies once approved. The app warns before applying a discount above the 15% cap. Fixed-amount discounts can only be set by an admin.
4. If you have permission to adjust prices, you can type a line price by hand and later restore the generated price.
5. Optional: **Send Quote** to the customer by email (with the PDF) or SMS.

### Finalize and send to the cashier

1. Click **Finalize Quote**. This needs at least one billable line and a signed disclaimer.
2. Click **Send to Cashier** and confirm. The quote becomes an invoice in the Cashier queue and is now read-only for everyone.

If the cashier later gets a modification approved, the quote comes back to your Floor queue. Edit it, finalize it again and send it to the cashier again. The same invoice is updated; payments already taken stay on it, and the new total cannot be lower than what has been paid.

## Cashier (and manager)

### Take a payment

1. Go to **Cashier** and open the invoice (search by customer name, phone or invoice number; filter by status and date).
2. Click **Pay**, enter the amount and payment method (cash, credit card, debit card, bank transfer, cheque) and an optional reference.
3. A payment cannot be more than the balance. The invoice status updates to Partially Paid or Paid.
4. Use the menu to **send the receipt** or a payment reminder (by the customer's preferred channel, email or SMS) or to print the invoice PDF.

### Request a modification

Use this when the invoice needs changes that only the Floor can make.

1. On the invoice, click **Request Modification**.
2. Pick the admin who should review it, add a reason and click **Send Request**.
3. The admin gets an email and a notification. While the request is pending, a banner shows who it is waiting for.
4. When approved, the invoice leaves the Cashier queue and returns to the Floor queue. No payments can be taken until the Floor sends it back.

### Send work to the Technician

- If the invoice is fully paid, click **To Technician**. One job is created for each invoice line.
- If the invoice still has a balance, the button reads **Request Admin Approval** instead:
  1. Click it, pick an admin, optionally add a reason, and click **Send Request**.
  2. When the admin approves, the jobs are created automatically and the invoice appears in the Technician queue. If the admin declines, the invoice stays with you.
  3. While a request is waiting, the button is disabled and a yellow "Admin approval pending" banner shows on the invoice. If the balance is paid in full before the admin answers, you can click **To Technician**; the waiting request closes by itself.
- Admins do not need approval; they can send an invoice with a balance directly.

## Admin

### Respond to requests

Open the request from the email link or the notification bell.

- **Modification request**: **Approve Modification** returns the invoice to the Floor queue; declining leaves it with the cashier.
- **Admin approval to send to the Technician**: approving creates the jobs and routes the invoice to the Technician queue.
- **Discount request**: approve (optionally with a different percentage) or reject.

Only the admin the request was assigned to can respond.

### Delete an invoice

1. In **Cashier**, open the invoice menu and choose **Delete**. Only unpaid invoices with no jobs can be deleted.
2. The invoice is hidden, not erased. Its quote goes back to the Floor with status Pending. If the Floor finalizes and sends it again, the same invoice comes back.

Deleting a quote (admin only, from the quote's menu) hides the quote together with its invoice, payments and jobs. The records stay in the database.

### Other admin pages

- **Employees**: create staff, assign roles and locations, allow price adjustment, resend invites, reset PINs, deactivate and reactivate. An employee must be deactivated before they can be deleted.
- **Manage**: Job Types, Vehicle Sizes, Colors, Pricing, Pricing Config (steel discount, truck markup), Loyalty, Locations.
- **Daily report**: a PDF summary for a chosen day.
- **Customers**: also available to floor managers, cashiers and managers. Admins can restore deleted customers.

## Technician

The **Technician** page has three tabs: **Assign**, **In Progress** and **Completed**.

1. **Accept a job**: on the Assign tab, open the job, select the technician, choose an expected completion date (Today, Tomorrow, In a week or a date) and enter the **Technician Code** (your 4-digit PIN). Click **Accept Job**.
2. **Upload "before" proofs**: while the job is in progress, use **Upload proofs** to add photos or videos of the rim's condition.
3. **Complete a job**: click **Complete Job**, upload at least one photo or video of the finished work (required unless the invoice already has one), add notes and enter your code. When the last job of an invoice is done, the customer is notified automatically.
4. **Reverse a job**: if work must be redone, click **Reverse**, enter a reason and your code. The job goes back to the Assign tab and the reversal is recorded.

Five wrong codes lock your code for 15 minutes.

File limits: photos up to 10 MB (JPEG, PNG, HEIC), videos up to 500 MB and 5 minutes (MP4, MOV).

Managers can view the Technician page but cannot accept, complete or reverse jobs.

## Inventory (cashier, manager, admin)

The **Inventory** page has tabs: **Overnight**, **Ready For Pickup**, **Outstanding Balance**, **Missing**, **Picked Up**, with a date filter and search.

- **Mark as Overnight** or **Mark as Missing** from a job's actions, with an optional note. Admins are notified about overnight jobs.
- **Pickup** (Ready For Pickup tab): pickup is for the whole invoice.
  1. All jobs on the invoice must be completed and the balance must be zero. If there is a balance, collect payment in Cashier first.
  2. Click **Pickup**, have the customer sign on screen, add a note if needed and confirm.
  3. All jobs on the invoice move to Picked Up. The signature is kept and can be viewed later from the customer's job history.

## Dashboard (all roles)

The Dashboard has two tabs.

### Overview

- Four cards for the selected date range: **Total Revenue**, **Outstanding Invoices**, **Active Jobs**, **Overnight Jobs**, each with the change against the previous period.
- Technician activity, and an **Attention Required** card (unassigned, overdue, missing, ready for pickup, unpaid). Click a badge to see the list, if your role has access to that data.
- **Revenue Report**: click **View Report** on the revenue card. Choose a date range and **Group By** Daily, Monthly or Yearly. Revenue counts payments on the day they were received (Jamaica time), so a partly paid invoice contributes to each period in which a payment came in. Click **Export** to download an Excel file of the report.
- **Latest Invoices**: filter by date type (**Invoice Date** or **Paid Date**), payment status (Paid, Partially Paid, Unpaid) and search by customer name or invoice number. **Export** downloads the filtered list (all pages) as Excel. Each row can also be sent to the customer.

### Completed Jobs

A list of completed and picked-up jobs, plus jobs marked Overnight or Missing in Inventory. Job ID is the invoice number; Total and Balance belong to the whole invoice. Filter by date type (**Date Received** or **Pickup Date**), job status (Overnight, Ready for Pickup, Outstanding Balance, Missing, Picked Up), payment status and whether the job was **Reversed**. **Export** downloads the filtered list as Excel, including the reversal reason.

Revenue, invoices and completed jobs are for the location you are signed in to. Active Jobs and Overnight Jobs count every location.
