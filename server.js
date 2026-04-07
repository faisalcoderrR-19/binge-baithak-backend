import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import cors from 'cors';

const app = express();
app.use(cors());

const httpServer = createServer(app);
const io = new Server(httpServer, {
    cors: { origin: "*" }
});

let rooms = {};

io.on('connection', (socket) => {
    socket.on('join_room', ({ roomId, username }) => {
        socket.join(roomId);
        socket.roomId = roomId;
        socket.username = username;

       
        if (!rooms[roomId]) {
            rooms[roomId] = {
                participants: [],
                currentVideoId: 'twq9qQBkvMc',
                currentTime: 0,
                isPlaying: false
            };
        }

        // Add user to room
        rooms[roomId].participants = rooms[roomId].participants.filter(p => p.id !== socket.id);
        const hasHost = rooms[roomId].participants.some(p => p.role === 'Host');
        const role = hasHost ? 'Participant' : 'Host';
        rooms[roomId].participants.push({ id: socket.id, username, role });


        // Force initial sync to the newly joined user
        socket.emit('sync_action', {
            action: 'initial_sync',
            videoId: rooms[roomId].currentVideoId,
            time: rooms[roomId].currentTime,
            isPlaying: rooms[roomId].isPlaying
        });

        io.to(roomId).emit('user_joined', { participants: rooms[roomId].participants });
        socket.emit('set_role', role);
    });

    socket.on('video_action', (data) => {
        const { roomId, action, videoId, time } = data;
        const room = rooms[roomId];

        if (room) {
            // Store state in backend
            if (action === 'change_video') {
                room.currentVideoId = videoId;
                room.currentTime = 0;
                room.isPlaying = true;
            }
            if (action === 'time_update' || action === 'seek') room.currentTime = time;
            if (action === 'play') room.isPlaying = true;
            if (action === 'pause') room.isPlaying = false;
        }

        // Authorize action
        const user = room?.participants.find(p => p.id === socket.id);
        if (user?.role === 'Host' || user?.role === 'Moderator') {
            // Send action to EVERYONE in the room EXCEPT the sender
            socket.to(roomId).emit('sync_action', data);
        }
    });

    socket.on('make_moderator', ({ roomId, targetId }) => {
        const room = rooms[roomId];
        if (!room) return;
        const sender = room.participants.find(p => p.id === socket.id);
        if (sender && sender.role === 'Host') {
            const target = room.participants.find(p => p.id === targetId);
            if (target) {
                target.role = 'Moderator';
                io.to(roomId).emit('user_joined', { participants: room.participants });
                io.to(targetId).emit('set_role', 'Moderator');
            }
        }
    });

    socket.on('leave_custom', (data) => {
        const roomId = data?.roomId || socket.roomId;
        if (roomId && rooms[roomId]) {
            rooms[roomId].participants = rooms[roomId].participants.filter(p => p.id !== socket.id);
            io.to(roomId).emit('user_left_msg', { message: `${socket.username || 'User'} has left the room.` });
            io.to(roomId).emit('user_joined', { participants: rooms[roomId].participants });
        }
        socket.disconnect();
    });

    socket.on('send_message', ({ roomId, message }) => {
        const user = rooms[roomId]?.participants.find(p => p.id === socket.id);
        if (user) {
            io.to(roomId).emit('receive_message', {
                id: socket.id,
                username: user.username,
                text: message,
                time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
            });
        }
    });

    socket.on('disconnect', () => {
        for (const roomId in rooms) {
            const index = rooms[roomId].participants.findIndex(p => p.id === socket.id);
            if (index !== -1) {
                const leftUser = rooms[roomId].participants[index];
                rooms[roomId].participants.splice(index, 1);
                io.to(roomId).emit('user_left_msg', { message: `${leftUser.username} left.` });
                
                if (leftUser.role === 'Host' && rooms[roomId].participants.length > 0) {
                    rooms[roomId].participants[0].role = 'Host';
                    io.to(rooms[roomId].participants[0].id).emit('set_role', 'Host');
                }
                io.to(roomId).emit('user_joined', { participants: rooms[roomId].participants });
            }
        }
    });
});

httpServer.listen(5000, () => console.log(`🚀 Server on port 5000`));


