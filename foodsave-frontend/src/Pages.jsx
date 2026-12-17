import { Link } from 'react-router-dom';
import { Leaf } from 'lucide-react';

const pages = {
  about: ['About FoodSave', ['FoodSave connects kitchens that have surplus food with organisations that can serve it before it spoils.',
    'Donors list what they have and when it must be collected. Approved NGOs request what they can use, and volunteers can help move it.', 'Every meal matters.']],
  guidelines: ['Food donation guidelines', ['FoodSave does not inspect or certify food. Donors are responsible for the accuracy of what they list, and NGOs decide whether food is suitable for the people they serve.',
    'Only donate food that is safe to eat: prepared hygienically, stored as described, and well within its use-by date.',
    'Always state when the food was prepared, how it has been stored, and any allergens. Set a realistic pickup deadline.',
    'Never list food that has been served to others, has been left out, or that you would not eat yourself.',
    'If food seems unsafe when it arrives, do not distribute it. Report it from the Complaints page so an admin can act.',
    'Follow the food safety rules that apply in your area, including those of the Food Safety and Standards Authority of India (FSSAI).']],
  privacy: ['Privacy policy', ['This is a plain-language draft. Have it reviewed before you launch FoodSave publicly.',
    'We keep the details you give us: your name, email, phone, organisation, address and location, the food you list or request, and the documents you upload for verification.',
    'Organisation addresses are shown to the other party only after a request is accepted. Verification documents are visible only to you and to FoodSave admins.',
    'Passwords are stored as one-way hashes. We do not sell your data.', 'You can update your details from your profile page.']],
  terms: ['Terms and conditions', ['This is a plain-language draft. Have it reviewed before you launch FoodSave publicly.',
    'FoodSave is a platform that connects donors, NGOs and volunteers. It is not a party to any donation and does not guarantee the safety or quality of any food.',
    'You agree to give accurate information, to keep your login private, and to use FoodSave only for sharing surplus food.',
    'Admins may suspend accounts or listings that break these terms or put people at risk.']],
  contact: ['Contact us', ['Questions or problems? Log in and use the Complaints page so an admin can follow up with you.',
    'For anything else, write to the person who runs this FoodSave site. Add their contact email here before you launch.']]
};

export function StaticPage({ page }) {
  const [title, body] = pages[page];
  return <div className="lp"><div className="lp-hero slim"><nav><Link to="/" className="logo"><Leaf size={22} /> FoodSave</Link><div><Link to="/login">Log in</Link></div></nav></div>
    <article className="page prose"><h1>{title}</h1>{body.map((t, i) => <p key={i}>{t}</p>)}</article>
    <footer><Link to="/">Home</Link></footer></div>;
}
