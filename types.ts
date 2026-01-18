
export type LeadStatus = 'Pending' | 'Called' | 'Interested' | 'Not Interested' | 'No Time';

export interface Lead {
  id: string;
  name: string;
  number: string;
  address: string;
  course: string;
  status: LeadStatus;
  createdAt: number;
}

export interface CallLog {
  timestamp: number;
  message: string;
  type: 'agent' | 'user';
}
