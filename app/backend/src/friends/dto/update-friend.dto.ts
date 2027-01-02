import { IsIn } from 'class-validator';
import { FriendStatus } from '../entities/friend.entity';

export const FRIEND_REQUEST_RESPONSE_STATUSES = [
  FriendStatus.ACCEPTED,
  FriendStatus.REJECTED,
] as const;

export type FriendRequestResponseStatus =
  (typeof FRIEND_REQUEST_RESPONSE_STATUSES)[number];

export class UpdateFriendDto {
  @IsIn(FRIEND_REQUEST_RESPONSE_STATUSES)
  status: FriendRequestResponseStatus;
}
