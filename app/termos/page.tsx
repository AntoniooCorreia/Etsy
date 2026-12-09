export const metadata = { title: 'Terms & refunds' }

export default function Terms() {
  const store = process.env.STORE_NAME || 'Motor Digital'
  return (
    <section className="hero" style={{ maxWidth: 760 }}>
      <h1>Terms & refunds</h1>
      <p style={{ marginTop: 16 }}>
        {store} sells digital spreadsheet templates delivered as a download. No physical item is shipped.
      </p>
      <h2>Licence</h2>
      <p>Each purchase gives you a personal licence to use and edit the template for yourself or your own business. You may not resell, share or redistribute the file.</p>
      <h2>Right of withdrawal</h2>
      <p>Because the file is delivered immediately, you are asked at checkout to agree to immediate delivery and to acknowledge that you lose the 14-day right of withdrawal once the download is made available, as allowed for digital content under EU consumer law.</p>
      <h2>Problems with a file</h2>
      <p>If the file does not open or does not work as described, reply to your Stripe receipt email within 30 days and we will fix it or refund you.</p>
      <h2>No professional advice</h2>
      <p>The templates are organisational tools. They are not financial, tax or legal advice.</p>
      <h2>AI</h2>
      <p>Templates are created with AI assistance and automatically checked for formula errors.</p>
    </section>
  )
}
