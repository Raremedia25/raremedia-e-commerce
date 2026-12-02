/** The store's public contact details, shown in the footer. Change them here. */
export const storeContact = {
  email: 'raremedia4@gmail.com',
  /** As customers in Rwanda dial it. */
  phoneDisplay: '0781 425 110',
  /** International format without "+" or spaces, used for call and WhatsApp links. */
  phoneInternational: '250781425110',
  location: 'Rwanda',
}

export const mailLink = `mailto:${storeContact.email}`
export const phoneLink = `tel:+${storeContact.phoneInternational}`
export const whatsappLink = `https://wa.me/${storeContact.phoneInternational}`
