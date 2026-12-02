export const INDIAN_STATES = [
  'Andhra Pradesh',
  'Arunachal Pradesh',
  'Assam',
  'Bihar',
  'Chhattisgarh',
  'Delhi',
  'Goa',
  'Gujarat',
  'Haryana',
  'Himachal Pradesh',
  'Jharkhand',
  'Karnataka',
  'Kerala',
  'Madhya Pradesh',
  'Maharashtra',
  'Manipur',
  'Meghalaya',
  'Mizoram',
  'Nagaland',
  'Odisha',
  'Punjab',
  'Rajasthan',
  'Sikkim',
  'Tamil Nadu',
  'Telangana',
  'Tripura',
  'Uttar Pradesh',
  'Uttarakhand',
  'West Bengal',
] as const;

export const EDUCATION_LEVELS = [
  'Below 10th',
  '10th Pass',
  '12th Pass',
  'Diploma / ITI',
  'Undergraduate / Graduate',
  'Postgraduate',
] as const;

export const OCCUPATIONS = [
  'Student',
  'Farmer / Agricultural Worker',
  'Small Business Owner / Self-Employed',
  'Salaried Employee',
  'Unemployed / Job Seeker',
  'Homemaker',
  'Artisan / Craftsperson',
  'Senior Citizen / Retired',
] as const;

export const INCOME_RANGES = [
  { label: 'Below 1.5 Lakh', maxAmount: 150000 },
  { label: '1.5 - 3 Lakh', maxAmount: 300000 },
  { label: '3 - 6 Lakh', maxAmount: 600000 },
  { label: '6 - 10 Lakh', maxAmount: 1000000 },
  { label: 'Above 10 Lakh', maxAmount: 2500000 },
] as const;

export const SCHEME_CATEGORIES = [
  'Healthcare',
  'Education',
  'Agriculture',
  'Housing',
  'Women and Child Development',
  'Employment',
  'Business',
  'Pension',
  'Financial Assistance',
  'Skill Development',
] as const;

export const JOB_CATEGORIES = [
  'UPSC',
  'SSC',
  'Banking',
  'Railway',
  'Defence',
  'Police',
  'State Government',
  'Teaching',
  'PSU',
  'Apprenticeships',
] as const;
