import { paymentMethods } from '../../shared/constants/settingsLists'

// Suggestions only: any other category can be typed in.
export const COST_CATEGORIES = [
  'Materials & stock', 'Subcontractors', 'Tools & equipment', 'Equipment hire', 'Fuel', 'Vehicle repairs & licences',
  'Rent', 'Water & electricity', 'Phone & internet', 'Insurance', 'Bank charges', 'Accounting & legal',
  'Office & stationery', 'Software', 'Marketing', 'Safety gear & uniforms', 'Training', 'Travel & accommodation', 'Other',
]

// How money actually moved: "Account (30-Day)" is a promise to pay, not a payment.
export const moneyMethods = () => paymentMethods().filter(m => !/^account/i.test(m))
