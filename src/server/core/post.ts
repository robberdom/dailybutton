import { reddit } from '@devvit/web/server';

export const createPost = async () => {
  return await reddit.submitCustomPost({
    title: 'Daily Button: one try a day. Cash out before it blows.',
  });
};
